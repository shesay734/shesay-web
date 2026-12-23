import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { Icon } from '../icons.jsx';
import { FlowList } from './Home.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { Cover } from './Shelf.jsx';
import { RoomAvatar } from '../components/RoomAvatar.jsx';

// search_results_page.dart: matching publications and groups first
// (search_top_results), then the matching posts, with the app's FAB (Search)
// as the bottom bar. Before the first search the box waits at the top.
// openTeaRoom: members go to the group's chat, everyone else to its page.
async function openRoom(room) {
  const id = encodeURIComponent(room.id);
  const { data } = uid() ? await sb.from('tea_room_members').select('room_id').eq('room_id', room.id).eq('user_id', uid()).maybeSingle() : { data: null };
  go(data ? `/group/${id}` : `/group/${id}/info`);
}

function Results({ q }) {
  const [top, setTop] = useState(null);
  useEffect(() => {
    setTop(null);
    sb.rpc('search_top_results', { q }).then(({ data }) => setTop(data && typeof data === 'object' ? data : { publications: [], rooms: [], has_posts: true }));
  }, [q]);
  if (!top) return <div class="page-loading"><span class="spinner" /></div>;
  const pubs = top.publications || [], rooms = top.rooms || [];
  const header = (
    <>
      {pubs.length > 0 && <section class="search-section"><h3 class="section-title">{t('publication')}</h3>
        <div class="cover-row">{pubs.map(p => <Cover key={p.id} pub={{ ...p, author_name: p.author_name || p.author_nickname || '' }} />)}</div></section>}
      {rooms.length > 0 && <section class="search-section"><h3 class="section-title">{t('teaRoom')}</h3>
        <div class="search-rooms">{rooms.map(r => (
          <button key={r.id} class="search-room" onClick={() => openRoom(r)}><RoomAvatar room={r} size={56} /><span>{r.name || t('groupFallbackName')}</span></button>
        ))}</div></section>}
      {top.has_posts && <h3 class="section-title search-posts-title">{t('post')}</h3>}
    </>
  );
  if (top.has_posts) return <FlowList key={q} filters={{}} search={q} header={header} />;
  return <>{header}{!pubs.length && !rooms.length && <p class="empty">{t('noSearchResults')}</p>}</>;
}

export default function SearchPage({ q = '' }) {
  const [text, setText] = useState(q);
  const submit = e => { e.preventDefault(); const v = text.trim(); if (v) go(`/search/${encodeURIComponent(v)}`); };
  return (
    <div class="search-page">
      {!q && (
        <form class="search-box" onSubmit={submit}>
          <Icon name="search" size={22} color="#757575" />
          <input autoFocus value={text} onInput={e => setText(e.currentTarget.value)} placeholder={t('searchHint')} enterKeyHint="search" />
        </form>
      )}
      {q && <Results q={q} />}
      {q && <FabBar primary={[{ label: t('search'), query: q, search: v => v && go(`/search/${encodeURIComponent(v)}`) }]} />}
    </div>
  );
}
