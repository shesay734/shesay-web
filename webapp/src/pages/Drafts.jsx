import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { previewText } from '../format.js';
import { currentUrl } from '../media.js';
import { Icon } from '../icons.jsx';
import { toast } from '../ui.js';
import { ActionSheet } from '../components/ActionSheet.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { ask, sheet } from '../components/dialogs.jsx';
import { matchesContentSearch } from '../search.js';

// drafts_page.dart: Report / Daily / Novel / Publication. Tap opens the
// editor; long press deletes; Manage selects several for List or Delete.
// Drafts kept only on a phone stay in the app.
// l10n: report daily novel publication
const TABS = [['report', 'report'], ['daily', 'daily'], ['novel', 'novel'], ['publication', 'publication']];
const two = n => String(n).padStart(2, '0');
const when = raw => { const d = new Date(raw); return isNaN(d) ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const byId = list => new Map((Array.isArray(list) ? list : []).filter(r => r?.id != null).map(r => [String(r.id), r]));

async function loadDrafts() {
  const { data, error } = await sb.rpc('get_drafts_bundle');
  if (error) throw error;
  const src = data || {};
  const posts = byId(src.posts), appends = byId(src.post_updates), chapters = byId(src.chapters), pubs = byId(src.publications);
  const all = [];
  for (const p of pubs.values()) {
    if (p.status === 'listed' || p.retired_at || p.status === 'retired') continue;
    const owned = (src.publication_contents || []).filter(r => String(r?.parent_content_id) === String(p.id));
    all.push({ ...p, _type: 'publication', _owned: owned });
  }
  for (const row of src.master || []) {
    const id = String(row.content_id || '');
    const source = row.content_type === 'post' ? posts.get(id) : row.content_type === 'novel' ? chapters.get(id) : row.content_type === 'post_update' ? appends.get(id) : null;
    if (!source) continue;
    const item = { ...source, _failed: row.compliance === 'noncompliant' };
    item.publication_id ??= row.parent_content_type === 'publication' ? row.parent_content_id : null;
    if (row.content_type === 'novel') { item._type = 'chapter'; item.post_type = 'novel'; }
    else if (row.content_type === 'post_update') item._type = 'append';
    else item._type = ['auto_reviewing', 'manual_reviewing'].includes(row.compliance) || row.awaiting_publication_review === true ? 'reviewing' : 'post';
    all.push(item);
  }
  for (const d of src.chapter_edits || []) {
    const ch = d.publication_chapters || {};
    if (ch.publication_id != null) continue;
    all.push({ ...ch, title: d.title, content: d.content, updated_at: d.updated_at, _type: 'chapter_edit', post_type: 'novel' });
  }
  all.sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
  // A follow-up shows its report's title; a publication's content its title.
  const reportIds = [...new Set(all.filter(d => d._type === 'append' && d.post_id).map(d => d.post_id))];
  const reports = new Map();
  if (reportIds.length) {
    const { data: rows } = await sb.from('posts').select('id,title,content').in('id', reportIds);
    for (const r of rows || []) reports.set(r.id, (r.title || '').trim() || previewText(r.content || '').split('\n')[0]);
  }
  const pubIds = [...new Set(all.filter(d => d._type !== 'publication' && d.publication_id).map(d => String(d.publication_id)))].filter(id => !pubs.has(id));
  const pubTitles = new Map([...pubs.values()].map(p => [String(p.id), p.title || '']));
  if (pubIds.length) {
    const { data: rows } = await sb.from('publications').select('id,title').in('id', pubIds);
    for (const r of rows || []) pubTitles.set(String(r.id), r.title || '');
  }
  for (const d of all) {
    if (d._type === 'append') d._report = reports.get(d.post_id) || '';
    else if (d._type !== 'publication' && d.publication_id) d.source_publication_title = d._source = pubTitles.get(String(d.publication_id)) || '';
  }
  return all;
}

const category = d => (d._type === 'append' ? 'report' : d._type === 'publication' ? 'publication' : d._type === 'chapter' || d._type === 'chapter_edit' ? 'novel' : d.post_type || 'report');

// Where a draft opens (openDraftItem).
function editorOf(d) {
  if (d._type === 'publication') return `/publication/${d.id}/manage`;
  if (d._type === 'append') return `/post/${d.post_id}/append?update=${d.id}`;
  if (d._type === 'chapter' || d._type === 'chapter_edit') return `/publication/${d.publication_id || 'draft'}/chapter/${d.id}/edit`;
  return `/write/${d.post_type === 'daily' ? 'daily' : 'report'}?id=${d.id}`;
}

async function deleteDraft(d) {
  if (d._type === 'chapter') return sb.from('publication_chapters').delete().eq('id', d.id).select('id').single();
  if (d._type === 'chapter_edit') return sb.from('publication_chapter_drafts').delete().eq('chapter_id', d.id).select('chapter_id').single();
  if (d._type === 'append') return sb.rpc('delete_own_draft_update', { target_update_id: d.id });
  return sb.rpc('delete_own_draft_post', { target_post_id: d.id });
}

// content_source_settings_sheet.dart: a publication stands for my own
// contents in it, except when I list a publication I own.
const sourceKind = d => (d._type === 'chapter' || d._type === 'chapter_edit' ? 'chapter' : d._type === 'append' ? 'append' : d._type === 'publication' ? 'publication' : 'post');
function sourceTargets(items, action, me) {
  const out = new Map();
  for (const d of items) {
    const kind = sourceKind(d);
    if (kind === 'publication' && (action !== 'list' || d.author_id !== me)) {
      for (const r of d._owned || []) {
        if (r?.creator_id !== me) continue;
        const k = r.content_type === 'novel' ? 'chapter' : r.content_type === 'post' ? 'post' : null;
        if (!k) continue;
        out.set(`${k}:${r.content_id}`, { kind: k, id: String(r.content_id), post_type: k === 'post' ? (r.post_type || (d.publication_type === 'forum' ? 'daily' : 'report')) : undefined });
      }
    } else out.set(`${kind}:${d.id}`, { kind, id: String(d.id), post_type: d.post_type, chapter_edit: d._type === 'chapter_edit' });
  }
  return [...out.values()];
}
const sourceError = e => (e?.own ? e.message : e?.message && /[\u3400-\u9fff]/.test(e.message) ? e.message : t('sourceSettingsFailed'));
async function applySource(items, action, publicationId) {
  const { data: { user } } = await sb.auth.getUser();
  const targets = sourceTargets(items, action, user?.id);
  if (!targets.length) throw Object.assign(new Error(t('noPersonalContentInPublication')), { own: true });
  const { data, error } = await sb.rpc('manage_my_content_sources', {
    items: targets.map(x => ({ kind: x.kind, id: x.id, ...(x.chapter_edit ? { chapter_edit: true } : {}) })),
    operation: action, target_publication_id: publicationId || null,
  });
  if (error) throw error;
  for (const r of data?.review || []) {
    const body = r.kind === 'chapter' ? { kind: 'text', chapter_id: String(r.id) } : { kind: 'text', value: `${r.title || ''}\n${r.content || ''}`, post_id: String(r.id), context: 'source_settings' };
    sb.functions.invoke('moderate-content', { body }).catch(() => {});
  }
}

// _MoveToPublicationSheet: my publications; one is tappable only when it
// takes every selected item (chapters → novel, daily posts → forum, reports
// and follow-ups → report collection). Resolves true once moved.
function MoveToPublication({ items, done }) {
  const [pubs, setPubs] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState(null);
  const load = async () => {
    setError(null);
    try {
      const { data: { user } } = await sb.auth.getUser();
      setMe(user?.id);
      const { data, error: e } = await sb.from('posts').select('id,title,publication_type,split_status,split_from_publication_id')
        .eq('author_id', user?.id).eq('post_type', 'publication').order('created_at', { ascending: false });
      if (e) throw e;
      setPubs((data || []).filter(p => !(p.split_status === 'split' && String(p.split_from_publication_id) === String(p.id))));
    } catch (_) { setError(t('publicationsLoadFailedRetry')); }
  };
  useEffect(() => { load(); }, []);
  const accepts = p => {
    const targets = sourceTargets(items, 'move', me);
    return targets.length > 0 && targets.every(x => (x.kind === 'chapter' ? p.publication_type === 'novel'
      : x.kind === 'append' ? p.publication_type === 'report_collection'
      : x.kind === 'post' ? (x.post_type === 'daily' ? p.publication_type === 'forum' : p.publication_type === 'report_collection') : false));
  };
  const pick = async id => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await applySource(items, 'move', id); done(true); } catch (e) { setError(sourceError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('moveToPublicationAction')} onClose={() => !busy && done(false)}>
      {busy && <div class="page-loading small"><span class="spinner" /></div>}
      {error && <p class="sheet-text error">{error}</p>}
      <div class="pub-options">
        {!pubs && !error ? <div class="page-loading small"><span class="spinner" /></div>
          : !pubs ? <button class="pub-option" onClick={load}>{t('retryAction')}</button>
          : !pubs.length ? <button class="pub-option" disabled>{t('noOwnPublications')}</button>
          : pubs.map(p => <button key={p.id} class="pub-option" disabled={busy || !accepts(p)} onClick={() => pick(p.id)}>{p.title || t('untitledPublication')}</button>)}
      </div>
    </Sheet>
  );
}

export default function Drafts() {
  const [all, setAll] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState('report');
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [menu, setMenu] = useState(null); // long-pressed draft
  const [manageMenu, setManageMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const press = useRef(null);

  const reload = () => loadDrafts().then(list => { setAll(list); setFailed(false); }).catch(() => { setFailed(true); toast(t('loadFailed')); });
  useEffect(() => { reload(); }, []);

  const toggle = id => setPicked(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selected = (all || []).filter(d => picked.has(d.id));
  const hold = d => ({
    onContextMenu: e => { if (managing) return; e.preventDefault(); setMenu(d); },
    onTouchStart: e => { if (managing) return; const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; setMenu(d); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  });

  const removeOne = async d => {
    if (!(await ask({ title: t('permanentlyDeleteDraft'), message: t('irreversible'), confirmLabel: t('delete'), danger: true }))) return;
    const { error } = await deleteDraft(d);
    if (error) { toast(t('deleteFailed')); return; }
    setAll(list => list.filter(x => x !== d));
    toast(t('deleted'));
  };
  const removeSelected = async () => {
    if (!(await ask({ title: t('deleteDraft'), message: t('confirmDeleteDraftDesc'), confirmLabel: t('delete'), danger: true }))) return;
    setBusy(true);
    let failedAny = false;
    for (const d of selected) { const { error } = await deleteDraft(d); if (error) failedAny = true; }
    setBusy(false);
    toast(t(failedAny ? 'deleteFailed' : 'deleted'));
    setPicked(new Set()); setManaging(false); reload();
  };
  // Bring online: standalone posts and follow-ups directly, a publication's
  // contents through list_publication_contents; review starts as in the app.
  const listSelected = async () => {
    setBusy(true);
    const review = [];
    try {
      const byPub = new Map();
      for (const d of selected) {
        if ((d._type === 'post' || d._type === 'chapter') && d.publication_id) {
          const k = String(d.publication_id);
          byPub.set(k, [...(byPub.get(k) || []), d.id]);
        }
      }
      for (const [pub, ids] of byPub) {
        const { data, error } = await sb.rpc('list_publication_contents', { target_publication_id: pub, target_content_ids: ids });
        if (error) throw error;
        review.push(...(data?.review || []));
      }
      for (const d of selected) {
        if (d._type === 'post' && !d.publication_id) {
          const { data: kept } = await sb.from('post_edit_drafts').select().eq('post_id', d.id).maybeSingle();
          const patch = { status: 'listed', ...(kept && d.post_type !== 'report' ? { title: kept.title, content: kept.content, cover_image_url: kept.cover_image_url } : {}) };
          const { data: row, error } = await sb.from('posts').update(patch).eq('id', d.id).select('id,title,content,status').single();
          if (error) throw error;
          if (row.status !== 'listed') review.push({ kind: 'post', ...row });
        } else if (d._type === 'append') {
          const { data: row, error } = await sb.from('post_updates').update({ status: 'listed' }).eq('id', d.id).select('status').single();
          if (error) throw error;
          if (row.status !== 'listed') review.push({ kind: 'append', id: d.id });
        }
      }
      for (const r of review) {
        const body = r.kind === 'chapter' ? { kind: 'text', chapter_id: r.id } : r.kind === 'append' ? { kind: 'text', update_id: r.id } : { kind: 'text', value: `${r.title || ''}\n${r.content || ''}`, post_id: r.id, context: 'source_settings' };
        sb.functions.invoke('moderate-content', { body }).catch(() => {});
      }
      toast(t(review.length ? 'publishSubmittedForReview' : 'publishSuccess'));
      setPicked(new Set()); setManaging(false); reload();
    } catch (_) {
      toast(t('operationFailedRetry'));
    } finally { setBusy(false); }
  };

  const sourceChanged = () => { setPicked(new Set()); setManaging(false); reload(); toast(t('sourceSettingsUpdated')); };
  const clearSelected = async () => {
    if (!selected.length) { toast(t('selectContentForSource')); return; }
    setBusy(true);
    try { await applySource(selected, 'clear'); sourceChanged(); } catch (e) { toast(sourceError(e)); } finally { setBusy(false); }
  };
  const moveSelected = async () => {
    if (!selected.length) { toast(t('selectContentForSource')); return; }
    if (await sheet(done => <MoveToPublication items={selected} done={done} />)) sourceChanged();
  };
  // Search (drafts_page _showSearch): the results open on the first tab
  // that has a match.
  // An empty search shows every draft again (no Back on the web).
  const search = q => {
    if (!q) { setQuery(''); return; }
    setQuery(q); setPicked(new Set());
    const first = TABS.find(([k]) => (all || []).some(d => category(d) === k && matchesContentSearch(d, q)));
    if (first) setTab(first[0]);
  };

  if (failed && !all) return <div class="empty">{t('loadFailed')}<div><button class="capsule" onClick={reload}>{t('retryAction')}</button></div></div>;
  if (!all) return <div class="page-loading"><span class="spinner" /></div>;
  const list = all.filter(d => category(d) === tab && matchesContentSearch(d, query));
  // Only something in a publication has a source to clear.
  const hasSource = selected.some(d => d._type === 'publication' || d.publication_id);
  const canList = selected.length > 0 && selected.every(d => d._type !== 'publication' && d._type !== 'chapter_edit' && d._type !== 'reviewing');

  return (
    <div class="drafts-page">
      <h1 class="page-title">{t('drafts')}</h1>
      <nav class="tabs">{TABS.map(([k, label]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(label)}</button>)}</nav>
      {!list.length && <p class="empty">{t('draftsEmpty')}</p>}
      {list.map(d => {
        const on = picked.has(d.id);
        const open = () => (managing ? toggle(d.id) : (location.hash = editorOf(d)));
        if (d._type === 'publication') {
          const cover = d.cover_image_url && !d.cover_image_deleted ? currentUrl(d.cover_image_url) : null;
          return (
            <div key={d.id} class={`draft-row pub${managing && on ? ' picked' : ''}`} onClick={open} {...hold(d)}>
              <span class="draft-cover">{cover ? <img src={cover} alt="" /> : <small>{t('noneLabel')}</small>}</span>
              <span class="draft-main"><span class="draft-title two">{d.title || t('noTitle')}</span></span>
              {managing && <span class={`pick round${on ? ' on' : ''}`} />}
            </div>
          );
        }
        const title = d._type === 'append' || d.post_type === 'daily' ? previewText(d.content || '').replace(/\s+/g, ' ').trim() : d.title || t('untitled');
        return (
          <div key={d.id} class={`draft-row${managing && on ? ' picked' : ''}`} onClick={open} {...hold(d)}>
            <span class="draft-main">
              <span class="draft-line">
                <span class="draft-title">{title}</span>
                {d._type === 'reviewing' && <span class="badge-review">{t('underReview')}</span>}
                {d._type === 'append' && <span class="badge-append">{t('append')}</span>}
              </span>
              <span class="draft-line sub">
                <span>{when(d.updated_at || d.created_at)}</span>
                {d._source ? <span class="draft-source"><Icon name="lensBlur" size={14} color="#bb69fb" />{d._source}</span>
                  : d._report ? <span class="draft-source">{d._report}</span> : null}
              </span>
            </span>
            {managing ? <span class={`pick round${on ? ' on' : ''}`} /> : d._failed && <span class="violation-mark">!</span>}
          </div>
        );
      })}
      <FabBar primary={managing
        ? [
            { label: t('selectAllAction'), ext: true, onClick: () => setPicked(s => new Set([...s, ...list.map(d => d.id)])) },
            { label: t('confirm'), ext: true, disabled: busy, onClick: () => (selected.length ? setManageMenu(true) : toast(t('selectDraftFirst'))) },
            { label: t('cancel'), ext: true, onClick: () => { setManaging(false); setPicked(new Set()); } },
            { label: t('search'), search, query },
          ]
        : [{ label: t('manage'), onClick: () => setManaging(true) }, { label: t('search'), search, query }]} />
      {menu && <ActionSheet onClose={() => setMenu(null)} options={[{ label: t('delete'), danger: true, onClick: () => removeOne(menu) }]} />}
      {manageMenu && (
        <ActionSheet onClose={() => setManageMenu(false)} options={[
          { label: t('bringOnlineAction'), disabled: !canList, onClick: listSelected },
          { label: t('clearSourceAction'), disabled: !hasSource, onClick: clearSelected },
          { label: t('moveToPublicationAction'), onClick: moveSelected },
          { label: t('permanentlyDelete'), danger: true, onClick: removeSelected },
        ]} />
      )}
    </div>
  );
}
