import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { toast } from '../ui.js';

// post_editor_page.dart, kept to the essentials: (report) cover and title,
// the text, images from Cloud Service, Publish. Free posts only: paid
// settings stay in the app. Listing starts the same review as in the app.
export const moderationText = (title, content) => [
  title.trim(),
  content.replace(/<!--[^>]*-->/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(),
].filter(Boolean).join('\n');

export default function Write({ type }) {
  const daily = type === 'daily';
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [cover, setCover] = useState(null);
  const [picking, setPicking] = useState(null); // 'cover' | 'body'
  const [busy, setBusy] = useState(false);
  const area = useRef(null);
  const id = useRef(crypto.randomUUID());

  const insertImages = urls => {
    const el = area.current;
    const at = el ? el.selectionStart ?? content.length : content.length;
    const block = urls.map(u => `![](${u})`).join('\n');
    const before = content.slice(0, at), after = content.slice(at);
    setContent(`${before}${before && !before.endsWith('\n') ? '\n' : ''}${block}\n${after}`);
  };
  const pick = urls => { const which = picking; setPicking(null); if (which === 'cover') setCover(urls[0]); else insertImages(urls); };

  const publish = async () => {
    if (busy) return;
    const head = daily ? '' : title.trim();
    const body = content.trim();
    if (!head && !body) { toast(t('fillTitleOrContent')); return; }
    if (!daily && !head) { toast(t('publishNeedTitle')); return; }
    setBusy(true);
    try {
      const row = { id: id.current, title: head, content: body, cover_image_url: daily ? null : cover, author_id: uid(), status: 'listed', post_type: daily ? 'daily' : 'report', publication_id: null };
      const { error } = await sb.from('posts').insert(row);
      if (error && error.code !== '23505') throw error;
      const { data } = await sb.from('posts').select('status').eq('id', id.current).maybeSingle();
      const waiting = data?.status !== 'listed';
      if (waiting) {
        sb.functions.invoke('moderate-content', { body: { kind: 'text', value: moderationText(head, body), post_id: id.current, context: daily ? 'daily_post' : 'report_post' } }).catch(() => {});
      }
      toast(t(waiting ? 'submittedReview' : 'publishSuccess'));
      go(`/user/${uid()}`);
    } catch (_) {
      toast(t('opFailed'));
      setBusy(false);
    }
  };

  return (
    <div class="write-page">
      <h1 class="page-title">{t(daily ? 'writeDaily' : 'writeReport')}</h1>
      {!daily && (
        <button class={`cover-box${cover ? ' has' : ''}`} onClick={() => setPicking('cover')}>
          {cover ? <img src={cover} alt="" /> : <span>{t('clickUploadCover')}</span>}
        </button>
      )}
      {!daily && <input class="write-title" value={title} maxLength={200} placeholder={t('fillTitle')} onInput={e => setTitle(e.currentTarget.value)} />}
      <textarea ref={area} class="write-body" value={content} placeholder={t('markdownBody')} onInput={e => setContent(e.currentTarget.value)} />
      <div class="write-tools">
        <button class="pill-btn ghost" onClick={() => setPicking('body')}>{t('uploadImage')}</button>
        <span class="spacer" />
        <button class="pill-btn solid" disabled={busy} onClick={publish}>{t('publish')}</button>
      </div>
      {picking && <CloudPicker max={picking === 'cover' ? 1 : 9} onClose={() => setPicking(null)} onPick={pick} />}
    </div>
  );
}
