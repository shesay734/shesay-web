import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go, hashQuery } from '../router.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { CloudFilePicker } from '../components/CloudFilePicker.jsx';
import { toast } from '../ui.js';

// post_editor_page.dart, kept to the essentials: (report) cover and title,
// the text, images from Cloud Service, Publish. Free posts only: paid
// settings stay in the app. Listing starts the same review as in the app.
export const moderationText = (title, content) => [
  title.trim(),
  content.replace(/<!--[^>]*-->/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(),
].filter(Boolean).join('\n');

// ?id= opens a draft; ?publication= (with ?tab= for a forum tab and
// ?after= for the position) posts into a publication, as the app's editor.
// l10n: submittedReview publishSuccess savedToDrafts saveRetry publishRetry
const isAllTab = tab => tab.title === 'All' || tab.title === t('feedAll');
export default function Write({ type }) {
  const daily = type === 'daily';
  const query = hashQuery();
  const draftId = query.get('id');
  const [publicationId, setPublicationId] = useState(query.get('publication'));
  const after = query.get('after');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [cover, setCover] = useState(null);
  const [picking, setPicking] = useState(null); // 'cover' | 'body'
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(!!draftId);
  const [tabs, setTabs] = useState(null);
  const [tab, setTab] = useState(query.get('tab') || '');
  const area = useRef(null);
  const id = useRef(draftId || crypto.randomUUID());
  // Saved once = the record exists (Save stays in the editor, item 316).
  const saved = useRef(!!draftId);

  useEffect(() => {
    if (!draftId) return;
    sb.from('posts').select('title,content,cover_image_url,publication_id,forum_tab_id').eq('id', draftId).maybeSingle().then(({ data }) => {
      if (data) {
        setTitle(data.title || ''); setContent(data.content || ''); setCover(data.cover_image_url || null);
        if (data.publication_id) setPublicationId(data.publication_id);
        if (data.forum_tab_id) setTab(data.forum_tab_id);
      }
      setLoading(false);
    });
  }, []);
  useEffect(() => {
    if (!daily || !publicationId) return;
    sb.from('forum_tabs').select('id,title,position,posting_permission').eq('forum_id', publicationId).order('position').then(({ data }) => {
      const postable = (data || []).filter(x => !isAllTab(x));
      setTabs(postable.length ? postable : [{ id: '', title: t('feedAll') }]);
      setTab(cur => (postable.some(x => x.id === cur) ? cur : postable[0]?.id || ''));
    });
  }, [publicationId]);

  const insertImages = urls => {
    const el = area.current;
    const at = el ? el.selectionStart ?? content.length : content.length;
    const block = urls.map(u => (u.startsWith('![') || u.startsWith('[') ? u : `![](${u})`)).join('\n');
    const before = content.slice(0, at), after = content.slice(at);
    setContent(`${before}${before && !before.endsWith('\n') ? '\n' : ''}${block}\n${after}`);
  };
  const pick = urls => { const which = picking; setPicking(null); if (which === 'cover') setCover(urls[0]); else insertImages(urls); };

  const write = async publish => {
    if (busy) return;
    const head = daily ? '' : title.trim();
    const body = content.trim();
    if (!head && !body) { toast(t('fillTitleOrContent')); return; }
    if (publish && !daily && !head) { toast(t('publishNeedTitle')); return; }
    setBusy(true);
    try {
      const row = {
        title: head, content: body, cover_image_url: daily ? null : cover, author_id: uid(),
        status: publish ? 'listed' : 'delisted', post_type: daily ? 'daily' : 'report', publication_id: publicationId || null,
        ...(daily && publicationId ? { forum_tab_id: tab || null } : {}),
      };
      const fresh = !saved.current;
      if (fresh) {
        const { error } = await sb.from('posts').insert({ id: id.current, ...row });
        if (error && error.code !== '23505') throw error;
        if (publicationId) await sb.rpc('position_publication_post', { target_publication_id: publicationId, target_content_id: id.current, after_content_id: after || null });
      } else {
        const { error } = await sb.from('posts').update(row).eq('id', id.current);
        if (error) throw error;
      }
      saved.current = true;
      if (!publish) { toast(t('savedToDrafts')); setBusy(false); return; }
      const { data } = await sb.from('posts').select('status').eq('id', id.current).maybeSingle();
      const waiting = data?.status !== 'listed';
      if (waiting) {
        sb.functions.invoke('moderate-content', { body: { kind: 'text', value: moderationText(head, body), post_id: id.current, context: daily ? 'daily_post' : 'report_post' } }).catch(() => {});
      }
      toast(t(waiting ? 'submittedReview' : 'publishSuccess'));
      if (publicationId) history.back(); else go(`/user/${uid()}`);
    } catch (_) {
      toast(t(publish ? 'publishRetry' : 'saveRetry'));
      setBusy(false);
    }
  };

  if (loading) return <div class="page-loading"><span class="spinner" /></div>;
  return (
    <div class="write-page">
      <h1 class="page-title">{t(daily ? 'writeDaily' : 'writeReport')}</h1>
      {tabs && (
        <div class="write-tab"><select value={tab} onChange={e => setTab(e.currentTarget.value)}>{tabs.map(x => <option key={x.id} value={x.id}>{x.title || t('feedAll')}</option>)}</select></div>
      )}
      {!daily && (
        <button class={`cover-box${cover ? ' has' : ''}`} onClick={() => setPicking('cover')}>
          {cover ? <img src={cover} alt="" /> : <span>{t('clickUploadCover')}</span>}
        </button>
      )}
      {!daily && <input class="write-title" value={title} maxLength={200} placeholder={t('fillTitle')} onInput={e => setTitle(e.currentTarget.value)} />}
      <textarea ref={area} class="write-body" value={content} placeholder={t('markdownBody')} onInput={e => setContent(e.currentTarget.value)} />
      <div class="write-tools">
        <button class="pill-btn ghost" onClick={() => setPicking('body')}>{t('uploadImage')}</button>
        <button class="pill-btn ghost" onClick={() => setPicking('file')}>{t('insertFileAction')}</button>
        <span class="spacer" />
        <button class="pill-btn ghost" disabled={busy} onClick={() => write(false)}>{t('save')}</button>
        <button class="pill-btn solid" disabled={busy} onClick={() => write(true)}>{t('publish')}</button>
      </div>
      {picking === 'file' && <CloudFilePicker onClose={() => setPicking(null)} onPick={pick} />}
      {picking && picking !== 'file' && <CloudPicker max={picking === 'cover' ? 1 : 9} onClose={() => setPicking(null)} onPick={pick} />}
    </div>
  );
}
