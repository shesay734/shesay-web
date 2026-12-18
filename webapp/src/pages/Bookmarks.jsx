import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { PostCard } from '../components/PostCard.jsx';
import { loadVerdicts } from '../media.js';
import { listImageUrls } from '../format.js';

// tracking_page.dart: everything bookmarked, newest first, from one RPC.
// Reports and dailies show as cards; publications and their chapters open on
// the website's publication page.
export default function Bookmarks() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    sb.rpc('get_bookmarks_bundle').then(({ data, error }) => {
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
      setRows(list);
    });
  }, []);
  return (
    <div>
      <h1 class="page-title">{t('tracking')}</h1>
      {!rows && <div class="page-loading"><span class="spinner" /></div>}
      {rows && !rows.length && <p class="empty">{failed ? t('loadFailed') : t('noBookmarks')}</p>}
      {rows && rows.map(p => (p.__pub || p.__chapter || (p.post_type !== 'report' && p.post_type !== 'daily'))
        ? <a key={p.id} class="list-row" href={`/publication.html?id=${encodeURIComponent(p.__pub ? p.id : p.publication_id || p.id)}`}>
            <strong>{p.title || t('publication')}</strong>
            {p.__parent?.title && !p.__pub && <span class="muted">{p.__parent.title}</span>}
          </a>
        : <div key={p.id} class="feed-row"><PostCard post={p} /></div>)}
    </div>
  );
}
