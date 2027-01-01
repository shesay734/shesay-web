import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid, lostUploadsKnown } from '../sb.js';
import { go, goBack, hashQuery } from '../router.js';
import { currentUrl } from '../media.js';
import { asDraft, untilSent, usesPending, isLost, stored } from '../pendingUploads.js';
import { editorClosed } from '../uploadNotice.js';
import { useAutosave } from '../autosave.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { useUploads } from '../components/cloudItems.jsx';
import { BodyEditor } from '../components/BodyEditor.jsx';
import { VersionHistory } from '../components/VersionHistory.jsx';
import { Icon } from '../icons.jsx';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';
import { ask, choose } from '../components/dialogs.jsx';
import { clearTagCache } from '../editorTools.js';
import { editorBody, savedBody, editorImages, withCovers, pluginUnfinished } from '../editorFormat.js';
import { coversOf } from '../format.js';

// post_editor_page.dart: (report) cover, language versions and title, the
// text with its pictures in place, Save and Publish. Free posts only: paid
// settings stay in the app. Listing starts the same review as in the app.
// What is written is saved by itself; a post readers already have stays as
// it is until Publish (save_post_edit keeps the edit apart).
export const moderationText = (title, content) => [
  title.trim(),
  content.replace(/<!--[^>]*-->/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(),
].filter(Boolean).join('\n');

// ?id= opens a draft; ?publication= (with ?tab= for a forum tab, ?folder= for
// a folder in it and ?after= for the position) posts into a publication.
// l10n: submittedReview publishSuccess savedToDrafts saveRetry publishRetry bringOnlineAction publish
const isAllTab = tab => tab.title === 'All' || tab.title === t('feedAll');
const LOCALES = ['en', 'es', 'fr', 'it', 'zh', 'de', 'pt', 'ja'];
const LOCALE_NAMES = { en: () => t('english'), fr: () => t('french'), it: () => t('italian'), es: () => t('spanish'), de: () => 'Deutsch', pt: () => 'Português', ja: () => '日本語', zh: () => t('chinese') };
const localeName = l => (LOCALE_NAMES[l] || LOCALE_NAMES.zh)();
const EMPTY = { title: '', content: '' };

async function open(id, daily) {
  const [{ data: post, error }] = await Promise.all([
    sb.from('posts').select('title,content,cover_image_url,publication_id,forum_tab_id,published_at').eq('id', id).maybeSingle(), lostUploadsKnown(),
  ]);
  if (error || !post) throw error || new Error('missing');
  const live = !!post.published_at;
  const [kept, rows] = await Promise.all([
    live ? sb.from('post_edit_drafts').select().eq('post_id', id).maybeSingle() : { data: null },
    daily ? { data: [] } : sb.from('post_translations').select('locale,title,content').eq('post_id', id),
  ]);
  if (kept.error || rows.error) throw kept.error || rows.error;
  const translated = list => Object.fromEntries(list.filter(([l]) => l && l !== 'base').map(([l, r]) => [l, { title: r?.title || '', content: editorBody(r?.content) }]));
  const published = translated(rows.data.map(r => [r.locale, r]));
  const edit = kept.data;
  return {
    live, published, versions: edit?.translations ? translated(Object.entries(edit.translations)) : published,
    publicationId: post.publication_id, ...(edit ? { title: edit.title, content: edit.content, cover: edit.cover_image_url, tab: edit.forum_tab_id || post.forum_tab_id }
      : { title: post.title, content: post.content, cover: post.cover_image_url, tab: post.forum_tab_id }),
  };
}

export default function Write({ type }) {
  const daily = type === 'daily';
  const query = hashQuery();
  const draftId = query.get('id'), folder = query.get('folder'), after = query.get('after'), firstTab = query.get('tab') || '';
  const [publicationId, setPublicationId] = useState(query.get('publication'));
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [covers, setCovers] = useState([]); // picked in the app
  const [cover, setCover] = useState(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(draftId ? 'loading' : 'ready'); // or 'failed'
  const [live, setLive] = useState(false); // readers have a version of it
  const [tabs, setTabs] = useState(null);
  const [tab, setTab] = useState(firstTab);
  // Language versions (reports): 'base' is the original.
  const [versions, setVersions] = useState({}); // locale → { title, content }
  const [active, setActive] = useState('base');
  const [managing, setManaging] = useState(false);
  const [restored, setRestored] = useState(0);
  const published = useRef({}); // translations as published, to tell which changed
  const id = useRef(draftId || crypto.randomUUID()).current;
  const created = useRef(!!draftId);
  const locales = Object.keys(versions);
  useUploads();

  const load = () => open(draftId, daily).then(d => {
    setTitle(d.title || ''); setContent(editorBody(d.content)); setCovers(coversOf(d.content)); setCover(isLost(d.cover) ? null : d.cover || null);
    setVersions(d.versions); published.current = d.published; setLive(d.live);
    if (d.publicationId) setPublicationId(d.publicationId);
    if (d.tab) setTab(d.tab);
    setState('ready');
  }).catch(() => setState('failed'));
  useEffect(() => { if (draftId) load(); }, []);
  useEffect(() => {
    if (!daily || !publicationId) return;
    sb.from('forum_tabs').select('id,title,position,posting_permission').eq('forum_id', publicationId).order('position').then(({ data }) => {
      const postable = (data || []).filter(x => !isAllTab(x));
      setTabs(postable.length ? postable : [{ id: '', title: t('feedAll') }]);
      setTab(cur => (postable.some(x => x.id === cur) ? cur : postable[0]?.id || ''));
    });
  }, [publicationId]);

  const base = active === 'base';
  const shown = base ? { title, content } : versions[active] || EMPTY;
  const setHead = v => (base ? setTitle(v) : setVersions(m => ({ ...m, [active]: { ...m[active], title: v } })));
  const setBody = v => (base ? setContent(v) : setVersions(m => ({ ...m, [active]: { ...m[active], content: v } })));
  const addLocale = async () => {
    const l = await choose(LOCALES.filter(x => !versions[x]).map(x => ({ label: localeName(x), value: x })));
    if (!l) return;
    setVersions(m => ({ ...m, [l]: EMPTY })); setActive(l);
  };
  // _removeLocale: deleting a language takes effect at once.
  const removeLocale = async l => {
    if (!await ask({ title: t('deleteLocaleVersion'), message: t('deleteLocaleConfirm', { locale: localeName(l) }), confirmLabel: t('delete') })) return;
    if (created.current) {
      const { error } = await sb.rpc('delete_post_translation', { target_post_id: id, target_locale: l });
      if (error) { toast(t('deleteFailedRetry')); return; }
    }
    delete published.current[l];
    setVersions(m => { const n = { ...m }; delete n[l]; return n; });
    if (active === l) setActive('base');
  };

  const head = daily ? '' : title.trim();
  const body = withCovers(savedBody(content), covers);
  const image = daily ? null : cover;
  const translations = daily ? [] : locales.map(l => ({ locale: l, title: versions[l].title.trim(), content: savedBody(versions[l].content) }));
  const used = [body, image, ...translations.map(v => v.content)].join('\n');
  const uploading = usesPending(used);
  const signature = state !== 'ready' ? null : JSON.stringify([head, body, image, tab, translations, uploading]);

  // Writes it down. mode: 'auto' (leaves the status alone), 'save', 'publish'.
  const store = async (mode, send) => {
    const run = async request => { const { error } = await send(request); if (error) throw error; };
    const kept = translations.filter(v => v.title || v.content);
    if (live && mode !== 'publish') {
      await run(sb.rpc('save_post_edit', {
        target_post_id: id, edited_title: head, edited_content: body, edited_cover_image_url: image, edited_forum_tab_id: (daily && publicationId && tab) || null,
        edited_translations: daily ? null : Object.fromEntries(kept.map(({ locale, ...v }) => [locale, v])),
      }));
      return;
    }
    const row = {
      title: head, content: body, cover_image_url: image, author_id: uid(), post_type: daily ? 'daily' : 'report', publication_id: publicationId || null,
      ...(daily && publicationId ? { forum_tab_id: tab || null } : {}), status: mode === 'publish' ? 'listed' : 'delisted',
    };
    if (created.current) {
      if (mode === 'auto') delete row.status;
      await run(sb.from('posts').update(row).eq('id', id));
    } else {
      const { error } = await send(sb.from('posts').insert({ id, ...row }));
      if (error && error.code !== '23505') throw error;
      created.current = true;
      if (publicationId) await run(sb.rpc('position_publication_post', { target_publication_id: publicationId, target_content_id: id, after_content_id: after || null }));
      if (folder && tab === firstTab) await run(sb.rpc('place_forum_post', { target_post_id: id, target_folder_id: folder }));
    }
    for (const v of kept) await run(sb.from('post_translations').upsert({ post_id: id, ...v }, { onConflict: 'post_id,locale' }));
  };
  const autosave = useAutosave(signature, async leaving => {
    if ((!head && !body) || (live && !daily)) return;
    await store('auto', request => asDraft(leaving ? untilSent(request) : request));
  });

  const write = async publish => {
    if (busy) return;
    if (live && !daily) { toast(t('publishedReportCannotModify')); return; }
    if (!head && !body) { toast(t('fillTitleOrContent')); return; }
    if (publish && !daily && !head) { toast(t('publishNeedTitle')); return; }
    if (publish && pluginUnfinished(body)) { toast(t('pluginUnfinished')); return; }
    setBusy(true);
    const leave = () => { autosave.stop(); if (publicationId) goBack(`/publication/${publicationId}`); else go(`/user/${uid()}`); };
    // Pictures on their way: kept as a draft, the editor closes, and it is
    // listed when they have arrived.
    let notice = null;
    try {
      await autosave.idle();
      if (!publish) {
        await store('save', asDraft);
        autosave.markSaved(signature);
        toast(t('savedToDrafts'));
        return;
      }
      if (uploading) {
        await store('auto', asDraft);
        notice = editorClosed(used);
        leave();
        await stored(used); // also what only a language version uses
      }
      await store('publish', notice ? untilSent : request => request);
      const { data } = await sb.from('posts').select('status').eq('id', id).maybeSingle();
      const waiting = data?.status !== 'listed';
      if (waiting) {
        // Only modified translations go to review with the original.
        const changed = translations.filter(v => { const p = published.current[v.locale]; return !p || p.title.trim() !== v.title || savedBody(p.content) !== v.content; });
        const value = [[head, body], ...changed.map(v => [v.title, v.content])].map(([a, b]) => moderationText(a, b)).filter(x => x.trim()).join('\n');
        sb.functions.invoke('moderate-content', { body: { kind: 'text', value, post_id: id, context: daily ? 'daily_post' : 'report_post' } }).catch(() => {});
      }
      clearTagCache();
      if (notice) { notice.done(); return; }
      toast(t(waiting ? 'submittedReview' : 'publishSuccess'));
      leave();
    } catch (error) {
      const message = restrictionMessage(error) || t(publish ? 'publishRetry' : 'saveRetry');
      if (notice) notice.failed(message); else toast(message);
    } finally { setBusy(false); }
  };

  if (state === 'failed') return <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={() => { setState('loading'); load(); }}>{t('retryAction')}</button></div></div>;
  if (state === 'loading') return <div class="page-loading"><span class="spinner" /></div>;
  return (
    <div class="write-page">
      {daily && (
        <div class="write-head">
          <h1>{t('writeDaily')}</h1>
          {tabs && <label class="write-tab"><select value={tab} onChange={e => setTab(e.currentTarget.value)}>{tabs.map(x => <option key={x.id} value={x.id}>{x.title || t('feedAll')}</option>)}</select></label>}
          <VersionHistory type="post" id={draftId} onRestore={v => { setContent(editorBody(v.content)); setCovers(coversOf(v.content)); setRestored(n => n + 1); }} />
        </div>
      )}
      {!daily && (
        <button type="button" class={`cover-box${cover ? ' has' : ''}`} onClick={() => setPicking(true)}>
          {cover ? <img src={currentUrl(cover)} alt="" /> : <span>{t('clickUploadCover')}</span>}
        </button>
      )}
      {!daily && (
        <div class="write-locales">
          <button type="button" disabled={locales.length === LOCALES.length} onClick={addLocale}>{t('addLocaleVersion')}<Icon name="arrowDropDown" size={18} /></button>
          {locales.length > 0 && <button type="button" onClick={() => setManaging(!managing)}>{t(managing ? 'cancel' : 'manage')}</button>}
        </div>
      )}
      {!daily && locales.length > 0 && (
        <div class="locale-tabs">
          {['base', ...locales].map(l => (
            <span key={l} class={`locale-tab${active === l ? ' on' : ''}`} onClick={() => setActive(l)}>
              {l === 'base' ? t('originalVersionLabel') : localeName(l)}
              {managing && l !== 'base' && <button type="button" aria-label={t('delete')} onClick={e => { e.stopPropagation(); removeLocale(l); }}><Icon name="close" size={14} /></button>}
            </span>
          ))}
        </div>
      )}
      {!daily && <input class="write-title" value={shown.title} maxLength={200} placeholder={t('fillTitle')} onInput={e => setHead(e.currentTarget.value)} />}
      <BodyEditor key={`${active}${restored}`} value={shown.content} onChange={setBody} limit={daily ? 9 : null} allowed={base ? null : new Set(editorImages(content))}
        actions={<>
          <button type="button" class="pill-btn black" disabled={busy} onClick={() => write(true)}>{t(daily ? 'bringOnlineAction' : 'publish')}</button>
          <button type="button" class="pill-btn outline" disabled={busy} onClick={() => write(false)}>{t('save')}</button>
        </>} />
      {picking && <CloudPicker only="images" max={1} onClose={() => setPicking(false)} onPick={([item]) => { setPicking(false); setCover(item.url); }} />}
    </div>
  );
}
