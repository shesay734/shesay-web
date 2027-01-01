import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { PostCard } from '../components/PostCard.jsx';
import { loadVerdicts } from '../media.js';
import { listImageUrls } from '../format.js';
import { readList } from '../translate.js';
import { toast } from '../ui.js';
import { FabBar } from '../components/FabBar.jsx';
import { ask } from '../components/dialogs.jsx';

// tracking_page.dart: everything bookmarked, newest first, from one RPC.
// Reports and dailies show as cards; publications and their chapters open on
// the website's publication page. Manage selects bookmarks to remove.
export default function Bookmarks() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const load = () => {
    readList('get_bookmarks_bundle').then(({ data, error }) => {
      if (error || !data) { setFailed(true); setRows([]); return; }
      const authors = Object.fromEntries((data.authors || []).map(a => [a.id, a]));
      const parents = Object.fromEntries((data.parent_publications || []).map(p => [p.id, p]));
      const liked = new Set((data.liked_ids || []).map(String));
      const found = {};
      for (const p of data.publications || []) found[p.id] = { ...p, post_type: p.post_type || 'publication', __pub: true };
      for (const p of data.posts || []) found[p.id] ??= p;
      for (const p of data.reader_posts || []) found[p.id] ??= { ...p, publication_id: p.publication_id || p.parent_content_id, __chapter: true };
      const list = (data.tracks || []).map(tr => found[tr.post_id]).filter(Boolean).map(p => {
        const a = authors[p.author_id] || {};
        return { ...p, author_nickname: a.nickname, author_avatar_url: a.avatar_url, author_role: a.role, __is_liked: liked.has(String(p.id)), __is_tracked: true, __parent: parents[p.publication_id] };
      });
      loadVerdicts(list.flatMap(p => listImageUrls(p)));
      setRows(list); setFailed(false);
    });
  };
  useEffect(load, []);
  const toggle = id => setPicked(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pickClick = id => e => { if (!managing) return; e.preventDefault(); e.stopPropagation(); toggle(String(id)); };
  const remove = async () => {
    if (!picked.size) return;
    if (!(await ask({ title: t('removeBookmark'), message: t('removePostsConfirm', { count: picked.size }), confirmLabel: t('remove') }))) return;
    const { data: { user } } = await sb.auth.getUser();
    const { error } = await sb.from('tracks').delete().eq('user_id', user?.id).in('post_id', [...picked]);
    if (error) { toast(t('removeFailed')); return; }
    setPicked(new Set()); setManaging(false); load();
  };
  const mark = id => managing && <span class={`pick round bookmark-pick${picked.has(String(id)) ? ' on' : ''}`} />;
  return (
    <div>
      <h1 class="page-title">{t('tracking')}</h1>
      {!rows && <div class="page-loading"><span class="spinner" /></div>}
      {rows && !rows.length && <p class="empty">{failed ? t('loadFailed') : t('noBookmarks')}</p>}
      {rows && rows.map(p => (p.__pub || p.__chapter || (p.post_type !== 'report' && p.post_type !== 'daily'))
        ? <a key={p.id} class={`list-row${managing ? ' picking' : ''}${picked.has(String(p.id)) ? ' picked' : ''}`} onClickCapture={pickClick(p.id)} href={p.__chapter && p.publication_id ? `#/publication/${encodeURIComponent(p.publication_id)}/chapter/${p.id}?type=novel` : `#/publication/${encodeURIComponent(p.__pub ? p.id : p.publication_id || p.id)}${p.__pub && p.publication_type ? `?type=${p.publication_type}` : ''}`}>
            <strong>{p.title || t('publication')}</strong>
            {p.__parent?.title && !p.__pub && <span class="muted">{p.__parent.title}</span>}
            {mark(p.id)}
          </a>
        : <div key={p.id} class={`feed-row${managing ? ' picking' : ''}${picked.has(String(p.id)) ? ' picked' : ''}`} onClickCapture={pickClick(p.id)}><PostCard post={p} />{mark(p.id)}</div>)}
      {rows && <FabBar primary={managing
        ? [
            { label: t('selectAllAction'), ext: true, onClick: () => setPicked(new Set(rows.map(p => String(p.id)))) },
            { label: t('remove'), ext: true, onClick: remove },
            { label: t('cancel'), ext: true, onClick: () => { setManaging(false); setPicked(new Set()); } },
          ]
        : [{ label: t('manage'), onClick: () => setManaging(true) }]} />}
    </div>
  );
}
