import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go, hashQuery } from '../router.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { CloudFilePicker } from '../components/CloudFilePicker.jsx';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';
import { Sheet } from '../components/Sheet.jsx';
import { Field } from '../components/Field.jsx';
import { activeHashtagQuery, tagSuggestions, clearTagCache, isVideoUrl, savedImageBlock, countMedia, POST_LINK_PREFIX, postQuoteToken } from '../editorTools.js';

// post_editor_page.dart: (report) cover and title, language versions, the
// text with the app's tools (Bold, Title, Quote article, Link, Insert file,
// # tag suggestions), pictures and videos from Cloud Service in the chosen
// layout, Publish. Free posts only: paid settings stay in the app. Listing
// starts the same review as in the app.
export const moderationText = (title, content) => [
  title.trim(),
  content.replace(/<!--[^>]*-->/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(),
].filter(Boolean).join('\n');

// ?id= opens a draft; ?publication= (with ?tab= for a forum tab and
// ?after= for the position) posts into a publication, as the app's editor.
// l10n: submittedReview publishSuccess savedToDrafts saveRetry publishRetry
const isAllTab = tab => tab.title === 'All' || tab.title === t('feedAll');
const LOCALES = ['en', 'es', 'fr', 'it', 'zh', 'de', 'pt', 'ja'];
const LOCALE_NAMES = { en: () => t('english'), fr: () => t('french'), it: () => t('italian'), es: () => t('spanish'), de: () => 'Deutsch', pt: () => 'Português', ja: () => '日本語', zh: () => t('chinese') };
const localeName = l => (LOCALE_NAMES[l] || LOCALE_NAMES.zh)();
// l10n: boldText title quote link displayText inputArticleLink linkFormatInvalid articleNotFound quoteArticleFailed quotedArticle insertLink cloudDailyImageLimit
// l10n: multiImageStyleTitle multiImageVertical multiImageSwipe multiImageCollage addLocaleVersion deleteLocaleVersion deleteLocaleConfirm originalVersionLabel deleteFailedRetry manage

// askImageLayout: "Select multi-image layout" when several are inserted.
function LayoutSheet({ onClose, onPick }) {
  return (
    <Sheet title={t('multiImageStyleTitle')} onClose={onClose}>
      <div class="layout-options">
        {[['vertical', 'multiImageVertical'], ['swipe', 'multiImageSwipe'], ['collage', 'multiImageCollage']].map(([k, label]) => (
          <button key={k} class="settings-row" onClick={() => onPick(k)}>{t(label)}</button>
        ))}
      </div>
    </Sheet>
  );
}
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
  // Language versions (reports): 'base' is the original.
  const [locales, setLocales] = useState([]);
  const [active, setActive] = useState('base');
  const [versions, setVersions] = useState({}); // locale → { title, content }
  const [live, setLive] = useState({}); // published translations, to tell which changed
  const [managing, setManaging] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [dialog, setDialog] = useState(null); // 'link' | 'quote' | { layout: lines }
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [tags, setTags] = useState(null); // { start, query, items }
  const tagTimer = useRef(0);
  const area = useRef(null);
  const id = useRef(draftId || crypto.randomUUID());
  // Saved once = the record exists (Save stays in the editor, item 316).
  const saved = useRef(!!draftId);

  useEffect(() => {
    if (!draftId || daily) return;
    sb.from('post_translations').select('locale,title,content').eq('post_id', draftId).then(({ data }) => {
      const rows = (data || []).filter(r => r.locale && r.locale !== 'base');
      if (!rows.length) return;
      const map = Object.fromEntries(rows.map(r => [r.locale, { title: r.title || '', content: r.content || '' }]));
      setVersions(map); setLive(map); setLocales(rows.map(r => r.locale));
    });
  }, []);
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

  // The text field shows the active language version.
  const bodyText = active === 'base' ? content : versions[active]?.content || '';
  const titleText = active === 'base' ? title : versions[active]?.title || '';
  const setBody = v => (active === 'base' ? setContent(v) : setVersions(m => ({ ...m, [active]: { ...m[active], content: v } })));
  const setHead = v => (active === 'base' ? setTitle(v) : setVersions(m => ({ ...m, [active]: { ...m[active], title: v } })));
  // Puts text at the cursor (replacing the selection) and leaves the cursor after it.
  const insertAt = (text, { block = false, select = null } = {}) => {
    const el = area.current;
    const start = el ? el.selectionStart ?? bodyText.length : bodyText.length;
    const end = el ? el.selectionEnd ?? start : start;
    const before = bodyText.slice(0, start), after = bodyText.slice(end);
    const pre = block && before && !before.endsWith('\n') ? '\n' : '';
    const post = block ? '\n' : '';
    setBody(`${before}${pre}${text}${post}${after}`);
    const cursor = before.length + pre.length + (select ? select[1] : text.length + post.length);
    requestAnimationFrame(() => { if (!el) return; el.focus(); el.setSelectionRange(select ? before.length + pre.length + select[0] : cursor, cursor); });
  };
  // wrapMd: Bold and Title wrap the selection, or a placeholder.
  const wrap = (left, right, placeholder) => {
    const el = area.current;
    const start = el?.selectionStart ?? bodyText.length, end = el?.selectionEnd ?? start;
    const sel = bodyText.slice(start, end) || placeholder;
    insertAt(`${left}${sel}${right}`, { select: [left.length, left.length + sel.length] });
  };
  // insertFile / the image picker: pictures and videos go in as one block
  // (asking the layout when there are several), links each on their line;
  // a daily post holds 9 pictures.
  const insertPicks = (lines, layout) => {
    const urls = [], links = [];
    for (const line of lines) {
      const m = /^!\[[^\]]*\]\(([^)\s]+)\)$/.exec(line) || /^<!--video:([^>\s]+)-->$/.exec(line);
      if (m) urls.push(m[1]); else if (line.startsWith('[') || line.startsWith('!')) links.push(line); else urls.push(line);
    }
    let media = urls;
    if (daily) {
      const room = 9 - countMedia(content);
      if (media.length > room) { toast(t('cloudDailyImageLimit')); media = media.slice(0, Math.max(0, room)); }
    }
    if (!media.length && !links.length) return;
    if (media.length > 1 && !layout) { setDialog({ layout: [...media.map(u => (isVideoUrl(u) ? `<!--video:${u}-->` : `![](${u})`)), ...links] }); return; }
    const blocks = [];
    for (let i = 0; i < media.length; i += 50) blocks.push(savedImageBlock(media.slice(i, i + 50), layout || 'vertical'));
    insertAt([...blocks, ...links].join('\n'), { block: true });
  };
  const pick = urls => { const which = picking; setPicking(null); if (which === 'cover') setCover(urls[0]); else insertPicks(urls); };
  const insertLink = () => {
    const text = linkText.trim(), url = linkUrl.trim();
    setDialog(null);
    if (text && url) insertAt(`[${text}](${url})`);
  };
  const insertQuote = async () => {
    const link = linkUrl.trim();
    setDialog(null);
    if (!link) return;
    const id = link.startsWith(POST_LINK_PREFIX) ? (/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/.exec(link) || [])[1] : null;
    if (!id) { toast(t('linkFormatInvalid')); return; }
    const { data: post, error } = await sb.from('posts').select('id,title,cover_image_url').eq('id', id).maybeSingle();
    if (error) { toast(t('quoteArticleFailed')); return; }
    if (!post) { toast(t('articleNotFound')); return; }
    insertAt(postQuoteToken({ id: String(post.id), title: String(post.title ?? t('noTitle')), cover: String(post.cover_image_url ?? '') }));
  };
  // HashtagSuggestionMenu: while a #tag is typed (a letter after the #),
  // existing tags show; picking one writes `#Tag ` in place.
  const watchTag = () => {
    const el = area.current;
    if (!el || el.selectionStart !== el.selectionEnd) { setTags(null); return; }
    const q = activeHashtagQuery(el.value, el.selectionStart);
    clearTimeout(tagTimer.current);
    if (!q || !q.query) { setTags(null); return; }
    tagTimer.current = setTimeout(() => tagSuggestions(q.query).then(items => {
      const now = activeHashtagQuery(area.current?.value || '', area.current?.selectionStart ?? 0);
      if (now && now.start === q.start && now.query === q.query) setTags(items.length ? { ...q, items } : null);
    }), 120);
  };
  const pickTag = tag => {
    const el = area.current;
    if (!tags || !el) return;
    const caret = el.selectionStart;
    const before = bodyText.slice(0, tags.start), after = bodyText.slice(caret);
    const inserted = `#${tag} `;
    setBody(`${before}${inserted}${after}`);
    setTags(null);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(before.length + inserted.length, before.length + inserted.length); });
  };
  const addLocale = l => { if (!l || locales.includes(l)) return; setLocales(x => [...x, l]); setVersions(m => ({ ...m, [l]: m[l] || { title: '', content: '' } })); setActive(l); };
  // _removeLocale: deleting a language takes effect at once (delete_post_translation).
  const removeLocale = async l => {
    setRemoving(null);
    if (saved.current) {
      const { error } = await sb.rpc('delete_post_translation', { target_post_id: id.current, target_locale: l });
      if (error) { toast(t('deleteFailedRetry')); return; }
    }
    setLocales(x => x.filter(y => y !== l));
    setVersions(m => { const n = { ...m }; delete n[l]; return n; });
    setLive(m => { const n = { ...m }; delete n[l]; return n; });
    if (active === l) setActive('base');
  };
  // Only modified translations go to review with the original.
  const translationsText = () => locales.map(l => versions[l]).filter((v, i) => v && (live[locales[i]]?.title !== v.title.trim() || live[locales[i]]?.content !== v.content.trim()))
    .map(v => moderationText(v.title, v.content)).filter(x => x.trim()).join('\n');
  const saveTranslations = async () => {
    for (const l of locales) {
      const v = versions[l] || {};
      const head = (v.title || '').trim(), body = (v.content || '').trim();
      if (!head && !body) continue;
      const { error } = await sb.from('post_translations').upsert({ post_id: id.current, locale: l, title: head, content: body }, { onConflict: 'post_id,locale' });
      if (error) throw error;
    }
  };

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
      if (!daily) await saveTranslations();
      if (!publish) { toast(t('savedToDrafts')); setBusy(false); return; }
      const { data } = await sb.from('posts').select('status').eq('id', id.current).maybeSingle();
      const waiting = data?.status !== 'listed';
      if (waiting) {
        const value = [moderationText(head, body), daily ? '' : translationsText()].filter(x => x.trim()).join('\n');
        sb.functions.invoke('moderate-content', { body: { kind: 'text', value, post_id: id.current, context: daily ? 'daily_post' : 'report_post' } }).catch(() => {});
      }
      toast(t(waiting ? 'submittedReview' : 'publishSuccess'));
      clearTagCache();
      if (publicationId) history.back(); else go(`/user/${uid()}`);
    } catch (error) {
      toast(restrictionMessage(error) || t(publish ? 'publishRetry' : 'saveRetry'));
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
      {!daily && (
        <div class="write-locales">
          <select class="locale-add" value="" onChange={e => addLocale(e.currentTarget.value)}>
            <option value="">{t('addLocaleVersion')}</option>
            {LOCALES.filter(l => !locales.includes(l)).map(l => <option key={l} value={l}>{localeName(l)}</option>)}
          </select>
          {locales.length > 0 && <button class="link plain" onClick={() => setManaging(!managing)}>{t(managing ? 'cancel' : 'manage')}</button>}
        </div>
      )}
      {!daily && locales.length > 0 && (
        <div class="locale-tabs">
          {['base', ...locales].map(l => (
            <span key={l} class={`locale-tab${active === l ? ' on' : ''}`} onClick={() => setActive(l)}>
              {l === 'base' ? t('originalVersionLabel') : localeName(l)}
              {managing && l !== 'base' && <button aria-label={t('delete')} onClick={e => { e.stopPropagation(); setRemoving(l); }}>×</button>}
            </span>
          ))}
        </div>
      )}
      {!daily && <input class="write-title" value={titleText} maxLength={200} placeholder={t('fillTitle')} onInput={e => setHead(e.currentTarget.value)} />}
      <div class="write-body-wrap">
        <textarea ref={area} class="write-body" value={bodyText} placeholder={t('markdownBody')}
          onInput={e => { setBody(e.currentTarget.value); watchTag(); }} onKeyUp={watchTag} onClick={watchTag} onBlur={() => setTimeout(() => setTags(null), 150)} />
        {tags && (
          <div class="tag-menu">{tags.items.map(it => (
            <button key={it.tag} onMouseDown={e => e.preventDefault()} onClick={() => pickTag(it.tag)}>{it.tag}<small>{it.count}</small></button>
          ))}</div>
        )}
      </div>
      <div class="write-tools">
        <button class="pill-btn ghost" onClick={() => wrap('**', '**', t('boldText'))}>{t('bold')}</button>
        <button class="pill-btn ghost" onClick={() => wrap('\n## ', '\n', t('title'))}>{t('title')}</button>
        <button class="pill-btn ghost" onClick={() => { setLinkUrl(''); setDialog('quote'); }}>{t('quote')}</button>
        <button class="pill-btn ghost" onClick={() => { const el = area.current; setLinkText(el ? bodyText.slice(el.selectionStart, el.selectionEnd) : ''); setLinkUrl('https://'); setDialog('link'); }}>{t('link')}</button>
        <button class="pill-btn ghost" onClick={() => setPicking('body')}>{t('uploadImage')}</button>
        <button class="pill-btn ghost" onClick={() => setPicking('file')}>{t('insertFileAction')}</button>
        <span class="spacer" />
        <button class="pill-btn ghost" disabled={busy} onClick={() => write(false)}>{t('save')}</button>
        <button class="pill-btn solid" disabled={busy} onClick={() => write(true)}>{t('publish')}</button>
      </div>
      {picking === 'file' && <CloudFilePicker onClose={() => setPicking(null)} onPick={pick} />}
      {picking && picking !== 'file' && <CloudPicker max={picking === 'cover' ? 1 : 9} onClose={() => setPicking(null)} onPick={pick} />}
      {dialog === 'link' && (
        <Sheet title={t('insertLink')} onClose={() => setDialog(null)} onConfirm={insertLink}>
          <div class="form-fields flush">
            <Field label="" value={linkText} onInput={setLinkText} placeholder={t('displayText')} />
            <Field label="" type="url" value={linkUrl} onInput={setLinkUrl} placeholder={t('link')} />
          </div>
        </Sheet>
      )}
      {dialog === 'quote' && (
        <Sheet title={t('quotedArticle')} onClose={() => setDialog(null)} onConfirm={insertQuote}>
          <div class="form-fields flush"><Field label="" type="url" value={linkUrl} onInput={setLinkUrl} placeholder={t('inputArticleLink')} /></div>
        </Sheet>
      )}
      {dialog?.layout && <LayoutSheet onClose={() => setDialog(null)} onPick={layout => { const lines = dialog.layout; setDialog(null); insertPicks(lines, layout); }} />}
      {removing && (
        <Sheet title={t('deleteLocaleVersion')} onClose={() => setRemoving(null)} onConfirm={() => removeLocale(removing)} confirmLabel={t('delete')}>
          <p>{t('deleteLocaleConfirm', { locale: localeName(removing) })}</p>
        </Sheet>
      )}
    </div>
  );
}
