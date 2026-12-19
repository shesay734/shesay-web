import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { relativeTime } from '../../format.js';
import { currentUrl, loadVerdicts, mediaView } from '../../media.js';
import { profileAccent } from '../../accent.js';
import { listImageUrls } from '../../format.js';
import { PostCard } from '../../components/PostCard.jsx';
import { PubBar } from '../../components/PubBar.jsx';
import { canContribute, loadFolders } from '../../publication.js';
import { FolderDirectory, OpenFolderHeader } from './Folders.jsx';

// publication_report_page.dart (report collections) and forum_reader_page.dart
// (forums): the posts of the publication from get_publication_posts_bundle,
// pinned first, then the folders, then the posts in no folder.
const PAGE = 12;
const isAllTab = tab => tab.title === 'All' || tab.title === t('feedAll');

function lockedFromCatalog(item) {
  return {
    id: item.content_id, author_id: item.content_author_id, title: item.title, content: '', cover_image_url: '',
    created_at: item.created_at, status: item.status, is_pinned: item.is_pinned === true, view_count: item.view_count || 0,
    like_count: item.like_count || 0, track_count: item.track_count || 0, is_paid: true, price: item.price, post_type: item.post_type,
    forum_tab_id: item.forum_tab_id, __locked_catalog: true,
    author_nickname: item.author_name, author_avatar_url: item.author_avatar_url, author_role: item.author_role,
  };
}

export default function PostsReader({ id, type }) {
  const forum = type === 'forum';
  const postType = forum ? 'daily' : 'report';
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState('latest');
  const [openFolder, setOpenFolder] = useState(null);
  const [tab, setTab] = useState(null);
  // forum_reader_page.dart: the background and the colour read from it,
  // shown together; null = no background (none, hidden or broken).
  const [bg, setBg] = useState(null);
  const paging = useRef({ offset: 0, more: true, busy: false });
  const sentinel = useRef(null);

  const page = (raw, signedIn) => {
    const posts = raw?.posts || [];
    const authors = new Map((raw?.authors || []).map(a => [String(a.id), a]));
    const liked = new Set((raw?.liked_post_ids || []).map(String)), tracked = new Set((raw?.tracked_post_ids || []).map(String));
    const rows = posts.map(p => {
      const a = authors.get(String(p.author_id)) || {};
      return { ...p, author_nickname: a.nickname, author_avatar_url: a.avatar_url, author_role: a.role, __is_liked: signedIn && liked.has(String(p.id)), __is_tracked: signedIn && tracked.has(String(p.id)) };
    });
    loadVerdicts(rows.flatMap(listImageUrls));
    return { rows, count: Number(raw?.candidate_count ?? posts.length), more: raw?.has_more === true };
  };

  const load = async () => {
    setFailed(false);
    try {
      const signedIn = !!session();
      const [{ data, error }, contributes, folders, { data: row }] = await Promise.all([
        sb.rpc('get_publication_posts_bundle', { target_publication_id: id, p_post_type: postType, p_author_id: null, p_limit: PAGE }),
        signedIn ? canContribute(id) : Promise.resolve(false),
        loadFolders(id),
        // The bundle carries only the current title, status and price; the
        // app has the rest (cover, background, introduction, owner) from the
        // row it was opened from, so read that row here.
        sb.from('posts').select('id,title,content,cover_image_url,cover_image_deleted,background_image_url,author_id,publication_type,status,is_paid,price').eq('id', id).maybeSingle(),
      ]);
      if (error || !data?.publication) throw error || new Error('missing');
      const pub = { ...(row || {}), ...data.publication };
      const first = page(data.page, signedIn);
      paging.current = { offset: first.count, more: first.more, busy: false };
      const whole = pub.is_paid === true && data.has_publication_access === true;
      const visible = new Set(first.rows.map(r => String(r.id)));
      const locked = signedIn && !whole ? (data.locked_posts || []).filter(i => i.post_type === postType && !visible.has(String(i.content_id))).map(lockedFromCatalog) : [];
      let tabs = [];
      if (forum) {
        tabs = (data.tabs || []).length ? data.tabs : [{ id: '', title: t('feedAll') }];
        setTab(cur => cur ?? (tabs[0]?.id ?? ''));
      }
      setState({
        pub, posts: [...first.rows, ...locked], folders, tabs, contributes,
        bookmarked: data.is_bookmarked === true, admin: data.is_publication_admin === true,
        postCount: Number(data.post_count) || 0,
      });
    } catch (_) { setFailed(true); }
  };
  useEffect(() => { load(); }, [id]);
  const bgRaw = forum ? (state?.pub?.background_image_url || '').trim() : '';
  useEffect(() => {
    setBg(null);
    if (!bgRaw) return;
    const url = currentUrl(bgRaw);
    let live = true;
    (async () => {
      await loadVerdicts([url]);
      if (!live || mediaView(url) === 'hidden') return;
      const accent = await profileAccent(url, null);
      if (live && accent) setBg({ url, ...accent });
    })();
    return () => { live = false; };
  }, [bgRaw]);

  const more = async () => {
    const p = paging.current;
    if (p.busy || !p.more) return;
    p.busy = true;
    const { data, error } = await sb.rpc('get_publication_posts_page', { target_publication_id: id, p_post_type: postType, p_offset: p.offset, p_limit: PAGE });
    p.busy = false;
    if (error) return;
    const next = page(data, !!session());
    paging.current = { offset: p.offset + next.count, more: next.more, busy: false };
    setState(s => ({ ...s, posts: [...s.posts, ...next.rows.filter(r => !s.posts.some(x => String(x.id) === String(r.id)))] }));
  };
  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const io = new IntersectionObserver(es => es[0].isIntersecting && more(), { rootMargin: '300px' });
    io.observe(node);
    return () => io.disconnect();
  }, [state?.posts.length]);
  // An open folder may hold posts that are not loaded yet: keep paging.
  useEffect(() => {
    if (!openFolder || !state) return;
    const missing = [...openFolder.itemIds].some(pid => !state.posts.some(p => String(p.id) === pid));
    if (missing && paging.current.more) more();
  }, [openFolder, state?.posts.length]);

  if (failed) return <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>;
  if (!state) return <div class="page-loading"><span class="spinner" /></div>;

  const { pub, folders } = state;
  const uid = session()?.user?.id;
  const owner = uid && uid === pub.author_id;
  const canManage = owner || state.admin;
  const time = p => new Date(p.created_at || 0).getTime();
  const compare = (a, b) => {
    const pin = (b.is_pinned === true) - (a.is_pinned === true);
    if (pin) return pin;
    if (sort === 'hot') { const v = (Number(b.view_count) || 0) - (Number(a.view_count) || 0); if (v) return v; }
    const pa = a.publication_position, pb = b.publication_position;
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    return time(b) - time(a);
  };
  const tabId = forum && tab ? tab : null;
  const activeTab = forum ? state.tabs.find(x => (x.id ?? '') === (tab ?? '')) : null;
  const inTab = p => !forum || !tabId || !activeTab || isAllTab(activeTab) || String(p.forum_tab_id || '') === String(tabId);
  const posts = state.posts.filter(inTab).sort(compare);
  const level = folders.filter(f => f.parentId === (openFolder?.id ?? null));
  const foldered = new Set(folders.flatMap(f => [...f.itemIds]));
  const pinned = openFolder ? [] : posts.filter(p => p.is_pinned === true);
  const regular = openFolder ? posts.filter(p => openFolder.itemIds.has(String(p.id))) : posts.filter(p => p.is_pinned !== true && !foldered.has(String(p.id)));
  const latestOf = folder => posts.filter(p => folder.itemIds.has(String(p.id))).sort((a, b) => time(b) - time(a));
  const rootFolders = !openFolder && level.length > 0;
  const back = () => setOpenFolder(openFolder.parentId ? folders.find(f => f.id === openFolder.parentId) || null : null);
  const sortMenu = (
    <select class="sort-select" value={sort} onChange={e => setSort(e.currentTarget.value)} aria-label={t('latest')}>
      <option value="latest">{t('latest')}</option>
      <option value="hot">{t('hottest')}</option>
    </select>
  );
  const create = () => {
    const after = regular.length ? `&after=${encodeURIComponent(regular[regular.length - 1].id)}` : '';
    const tabPart = forum && tabId && activeTab && !isAllTab(activeTab) ? `&tab=${encodeURIComponent(tabId)}` : '';
    location.hash = `/write/${forum ? 'daily' : 'report'}?publication=${encodeURIComponent(pub.id)}${tabPart}${after}`;
  };
  const list = [...pinned, ...regular];
  const cover = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;

  return (
    <div class="pub-page">
      {forum ? (
        <>
          {/* As the app: a 220 px header with the background faded into its
              own colour, the cover at its own proportions and the title with
              the post count at its foot; the introduction on that colour;
              white text on a dark colour. */}
          <header class={`forum-head${bg?.dark ? ' dark' : ''}`}>
            {bg && <img class="cover-bg" src={bg.url} alt="" crossOrigin="anonymous" />}
            {bg?.color && <span class="cover-bg-fade" style={{ background: `linear-gradient(to top, ${bg.color}, ${bg.color}00)` }} />}
            <div class="forum-row">
              <span class="forum-cover">{cover ? <img src={cover} alt="" /> : null}</span>
              <div class="forum-who">
                <h1 class="forum-title">{pub.title || t('forum')}</h1>
                <div class="forum-count">{t('folderItemsPosts', { count: state.postCount })}</div>
              </div>
            </div>
          </header>
          <p class={`forum-intro${bg?.dark ? ' dark' : ''}`} style={bg ? { background: bg.color || '#fff' } : null}>{pub.content || ''}</p>
          <nav class="tabs scroll">{state.tabs.map(x => <button key={x.id ?? ''} class={(x.id ?? '') === (tab ?? '') ? 'on' : ''} onClick={() => { setTab(x.id ?? ''); setOpenFolder(null); }}>{isAllTab(x) ? t('feedAll') : x.title}</button>)}</nav>
        </>
      ) : (
        <div class="pub-title-row">
          <h1>{pub.title || t('publication')}</h1>
          {!rootFolders && sortMenu}
        </div>
      )}
      <div style={{ height: `${!forum && pinned.length === 0 && (openFolder || level.length) ? 30 : forum ? 0 : 18}px` }} />
      {pinned.length > 0 && <div class="pub-section-head"><b>{t('pinReportAction')}</b></div>}
      {openFolder ? (
        <>
          <OpenFolderHeader folder={openFolder} onBack={back} reportReader={!forum} />
          {level.length > 0 && <FolderDirectory folders={level} all={folders} latestOf={forum ? null : latestOf} timeOf={p => relativeTime(p.created_at)} onOpen={setOpenFolder} reportReader={!forum} />}
        </>
      ) : rootFolders && (
        <>
          <FolderDirectory folders={level} all={folders} latestOf={forum ? null : latestOf} timeOf={p => relativeTime(p.created_at)} onOpen={setOpenFolder} reportReader={!forum} />
          <div class="all-row"><span>{t('feedAll')}</span>{!forum && sortMenu}</div>
        </>
      )}
      {!list.length && !level.length
        ? <p class="empty-inline pub-empty">{t('noContent')}</p>
        : list.map((p, i) => <div key={p.id} class={`feed-row${i === list.length - 1 ? ' last' : ''}`}><PostCard post={p} /></div>)}
      <div ref={sentinel} class="feed-end">{paging.current.more && <span class="spinner small" />}</div>
      <PubBar pub={pub} bookmarked={state.bookmarked} canManage={canManage} canSubmit={state.contributes} onCreate={create} />
    </div>
  );
}
