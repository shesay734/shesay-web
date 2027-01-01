import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { relativeTime } from '../../format.js';
import { currentUrl, loadVerdicts, mediaView } from '../../media.js';
import { profileAccent } from '../../accent.js';
import { listImageUrls } from '../../format.js';
import { PostCard } from '../../components/PostCard.jsx';
import { PubBar } from '../../components/PubBar.jsx';
import { PageTabs } from '../../components/PageTabs.jsx';
import { useTranslated } from '../../components/Translated.jsx';
import { bodyHtml } from '../../markdown.js';
import { readList } from '../../translate.js';
import { canContribute, loadFolders, loadPurchased } from '../../publication.js';
import { FolderDirectory, OpenFolderHeader } from './Folders.jsx';

// publication_report_page.dart (report collections) and forum_reader_page.dart
// (forums): the posts of the publication from get_publication_posts_bundle.
// A report collection: pinned first, then the folders, then the posts in no
// folder. A forum, newest first: "All" lists every post; a tab is a root
// folder and shows the folders in it, then its posts.
const PAGE = 12;
const isAllTab = tab => tab.title === 'All' || tab.title === t('feedAll');

function lockedFromCatalog(item) {
  return {
    id: item.content_id, author_id: item.content_author_id, title: item.title, content: '', cover_image_url: '',
    created_at: item.created_at, status: item.status, is_pinned: item.is_pinned === true, view_count: item.view_count || 0,
    like_count: item.like_count || 0, track_count: item.track_count || 0, is_paid: true, price: item.price, post_type: item.post_type,
    forum_tab_id: item.forum_tab_id, __locked_catalog: true, __translation: item.__translation, __server_translation: item.__server_translation,
    author_nickname: item.author_name, author_avatar_url: item.author_avatar_url, author_role: item.author_role,
  };
}

// The publications opened during this visit stay as they were left (place,
// tab, folder); the posts are read again behind them.
const left = new Map();

const ForumTitle = ({ text }) => SheSayMarkdown.plain(useTranslated(text));
// The introduction's Markdown shows its style, as in the app.
function ForumIntro({ text, accent }) {
  const shown = useTranslated(text);
  const html = useMemo(() => bodyHtml(shown), [shown]);
  return <div class={`forum-intro${accent?.dark ? ' dark' : ''}`} style={accent ? { background: accent.color || '#fff' } : null}><div class="post-body" dangerouslySetInnerHTML={{ __html: html }} /></div>;
}

export default function PostsReader({ id, type }) {
  const key = `${session()?.user?.id || ''} ${id}`;
  const before = left.get(key);
  const forum = type === 'forum';
  const postType = forum ? 'daily' : 'report';
  const [state, setState] = useState(before?.state ?? null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sort, setSort] = useState(before?.sort ?? 'latest');
  const [openFolder, setOpenFolder] = useState(before?.openFolder ?? null);
  const [tab, setTab] = useState(before?.tab ?? null);
  // forum_reader_page.dart: the background and the colour read from it,
  // shown together; null = no background (none, hidden or broken).
  const [bg, setBg] = useState(before?.bg ?? null);
  const [bgReady, setBgReady] = useState(!!before);
  const paging = useRef(before?.paging ?? { offset: 0, more: true, busy: false });
  const sentinel = useRef(null);
  const top = useRef(null);
  const touch = useRef(null);
  const now = useRef(null);
  now.current = state && { state, sort, openFolder, tab, bg, paging: { ...paging.current, busy: false } };
  useEffect(() => {
    // After the frame's own scroll to the top.
    if (before) requestAnimationFrame(() => scrollTo(0, before.y));
    let y = before?.y ?? 0;
    const note = () => { if (top.current?.isConnected) y = scrollY; };
    addEventListener('scroll', note, { passive: true });
    return () => { removeEventListener('scroll', note); if (!now.current) return; left.delete(key); left.set(key, { ...now.current, y }); if (left.size > 5) left.delete(left.keys().next().value); };
  }, []);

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
      const [{ data, error }, contributes, folders, { data: row }, purchased] = await Promise.all([
        readList('get_publication_posts_bundle', { target_publication_id: id, p_post_type: postType, p_author_id: null, p_limit: PAGE }),
        signedIn ? canContribute(id) : Promise.resolve(false),
        loadFolders(id),
        // The bundle carries only the current title, status and price; the
        // app has the rest (cover, background, introduction, owner) from the
        // row it was opened from, so read that row here.
        sb.from('posts').select('id,title,content,cover_image_url,cover_image_deleted,background_image_url,author_id,publication_type,status,is_paid,price,page_color').eq('id', id).maybeSingle(),
        loadPurchased(id),
      ]);
      if (error || !data?.publication) throw error || new Error('missing');
      const pub = { ...(row || {}), ...data.publication };
      const first = page(data.page, signedIn);
      // Reading again keeps the later pages already open below it.
      const oldest = Math.min(...first.rows.map(r => Date.parse(r.created_at) || 0));
      const fresh = new Set(first.rows.map(r => String(r.id)));
      const later = first.more && now.current ? now.current.state.posts.filter(p => !p.__locked_catalog && !fresh.has(String(p.id)) && (Date.parse(p.created_at) || 0) < oldest) : [];
      if (!later.length) paging.current = { offset: first.count, more: first.more, busy: false };
      const whole = pub.is_paid === true && data.has_publication_access === true;
      const visible = new Set([...first.rows, ...later].map(r => String(r.id)));
      const locked = signedIn && !whole ? (data.locked_posts || []).filter(i => i.post_type === postType && !visible.has(String(i.content_id))).map(lockedFromCatalog) : [];
      let tabs = [];
      if (forum) {
        tabs = (data.tabs || []).length ? data.tabs : [{ id: '', title: t('feedAll') }];
        setTab(cur => (tabs.some(x => (x.id ?? '') === cur) ? cur : tabs[0]?.id ?? ''));
      }
      setState({
        pub, posts: [...first.rows, ...later, ...locked], folders, tabs, contributes, purchased,
        bookmarked: data.is_bookmarked === true, admin: data.is_publication_admin === true,
        postCount: Number(data.post_count) || 0,
      });
    } catch (_) { if (!now.current) setFailed(true); }
  };
  useEffect(() => { load(); }, [id]);
  const bgRaw = forum ? (state?.pub?.background_image_url || '').trim() : '';
  const pageColor = state?.pub?.page_color;
  useEffect(() => {
    if (!state) return undefined;
    let live = true;
    (async () => {
      const url = bgRaw && currentUrl(bgRaw);
      if (url) await loadVerdicts([url]);
      // The owner's own colour first, else the one read from the picture.
      const accent = url && mediaView(url) !== 'hidden' ? await profileAccent(url, pageColor) : null;
      if (live) { setBg(accent && { url, ...accent }); setBgReady(true); }
    })();
    return () => { live = false; };
  }, [!state, bgRaw, pageColor]);

  const more = async () => {
    const p = paging.current;
    if (p.busy || !p.more) return;
    p.busy = true;
    setLoadingMore(true);
    const { data, error } = await readList('get_publication_posts_page', { target_publication_id: id, p_post_type: postType, p_offset: p.offset, p_limit: PAGE });
    p.busy = false;
    setLoadingMore(false);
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
  if (!state) return <div class="top-loading" />;

  const { pub, folders } = state;
  const uid = session()?.user?.id;
  const owner = uid && uid === pub.author_id;
  const canManage = owner || state.admin;
  const time = p => new Date(p.created_at || 0).getTime();
  const compare = (a, b) => {
    if (forum) return time(b) - time(a);
    const pin = (b.is_pinned === true) - (a.is_pinned === true);
    if (pin) return pin;
    if (sort === 'hot') { const v = (Number(b.view_count) || 0) - (Number(a.view_count) || 0); if (v) return v; }
    const pa = a.publication_position, pb = b.publication_position;
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    return time(b) - time(a);
  };
  const activeTab = forum ? state.tabs.find(x => (x.id ?? '') === (tab ?? '')) : null;
  const tabId = activeTab?.id && !isAllTab(activeTab) ? String(activeTab.id) : null;
  const posts = [...state.posts].sort(compare);
  const level = forum && !tabId ? [] : folders.filter(f => f.parentId === (openFolder?.id ?? tabId));
  const foldered = new Set(folders.flatMap(f => [...f.itemIds]));
  const pinned = forum || openFolder ? [] : posts.filter(p => p.is_pinned === true);
  const tabItems = tabId ? folders.find(f => f.id === tabId)?.itemIds : null;
  const regular = posts.filter(p => {
    const pid = String(p.id);
    if (openFolder) return openFolder.itemIds.has(pid);
    if (forum) return !tabId || !!tabItems?.has(pid) || (!foldered.has(pid) && String(p.forum_tab_id || '') === tabId);
    return p.is_pinned !== true && !foldered.has(pid);
  });
  const latestOf = folder => posts.filter(p => folder.itemIds.has(String(p.id))).sort((a, b) => time(b) - time(a));
  const rootFolders = !openFolder && level.length > 0;
  const back = () => setOpenFolder(openFolder.parentId && openFolder.parentId !== tabId ? folders.find(f => f.id === openFolder.parentId) || null : null);
  const sortMenu = (
    <select class="sort-select" value={sort} onChange={e => setSort(e.currentTarget.value)} aria-label={t('latest')}>
      <option value="latest">{t('latest')}</option>
      <option value="hot">{t('hottest')}</option>
    </select>
  );
  const openTab = next => {
    setTab(next);
    setOpenFolder(null);
    // Further down, the tab opens at its first post, under the bar.
    const start = top.current.getBoundingClientRect().top + scrollY - 53 - 29;
    if (scrollY > start) scrollTo(0, start);
  };
  // As in the app, a sideways swipe opens the tab beside this one.
  const swipe = forum && {
    onTouchStart: e => { const f = e.touches[0]; touch.current = e.touches.length > 1 || e.target.closest('.gallery-swipe') ? null : { x: f.clientX, y: f.clientY }; },
    onTouchEnd: e => {
      const from = touch.current, f = e.changedTouches[0];
      touch.current = null;
      if (!from || Math.abs(f.clientX - from.x) < 60 || Math.abs(f.clientX - from.x) < 2 * Math.abs(f.clientY - from.y)) return;
      const next = state.tabs[state.tabs.findIndex(x => (x.id ?? '') === (tab ?? '')) + (f.clientX < from.x ? 1 : -1)];
      if (next) openTab(next.id ?? '');
    },
  };
  const create = () => {
    const after = posts.length ? `&after=${encodeURIComponent(posts[posts.length - 1].id)}` : '';
    const tabPart = tabId ? `&tab=${encodeURIComponent(tabId)}` : '';
    location.hash = `/write/${forum ? 'daily' : 'report'}?publication=${encodeURIComponent(pub.id)}${tabPart}${after}`;
  };
  const list = [...pinned, ...regular];
  const cover = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;

  return (
    <div class="pub-page">
      {loadingMore && <div class="top-loading" />}
      {forum ? (
        <>
          {/* As the app: a 220 px header with the background faded into its
              own colour, the cover at its own proportions and the title with
              the post count at its foot; the introduction on that colour;
              white text on a dark colour. */}
          <div class={`forum-top${bgReady ? ' ready' : ''}`}>
            <header class={`forum-head${bg?.dark ? ' dark' : ''}`}>
              {bg && <img class="cover-bg" src={bg.url} alt="" crossOrigin="anonymous" />}
              {bg?.color && <span class="cover-bg-fade" style={{ background: `linear-gradient(to top, ${bg.color}, ${bg.color}00)` }} />}
              <div class="forum-row">
                <span class="forum-cover">{cover ? <img src={cover} alt="" /> : null}</span>
                <div class="forum-who">
                  <h1 class="forum-title"><ForumTitle text={pub.title || t('forum')} /></h1>
                  <div class="forum-count">{t('folderItemsPosts', { count: state.postCount })}</div>
                </div>
              </div>
            </header>
            <ForumIntro text={pub.content || ''} accent={bg} />
          </div>
          <PageTabs value={tab ?? ''} onChange={openTab} tabs={state.tabs.map(x => ({ id: x.id ?? '', label: isAllTab(x) ? t('feedAll') : x.title }))} />
        </>
      ) : (
        <div class="pub-title-row">
          <h1>{pub.title || t('publication')}</h1>
          {!rootFolders && sortMenu}
        </div>
      )}
      <div ref={top} class="pub-list" {...swipe}>
      <div style={{ height: `${!forum && pinned.length === 0 && (openFolder || level.length) ? 30 : forum ? 0 : 18}px` }} />
      {pinned.length > 0 && <div class="pub-section-head"><b>{t('pinReportAction')}</b></div>}
      {openFolder ? (
        <>
          <OpenFolderHeader folder={openFolder} onBack={back} reportReader={!forum} />
          {level.length > 0 && <FolderDirectory folders={level} all={folders} latestOf={forum ? null : latestOf} timeOf={p => relativeTime(p.created_at)} onOpen={setOpenFolder} isPurchased={state.purchased} reportReader={!forum} />}
        </>
      ) : rootFolders && (
        <>
          <FolderDirectory folders={level} all={folders} latestOf={forum ? null : latestOf} timeOf={p => relativeTime(p.created_at)} onOpen={setOpenFolder} isPurchased={state.purchased} reportReader={!forum} />
          {!forum && <div class="all-row"><span>{t('feedAll')}</span>{sortMenu}</div>}
        </>
      )}
      {!list.length && !level.length
        ? <p class="empty-inline pub-empty">{t('noContent')}</p>
        : list.map((p, i) => <div key={p.id} class={`feed-row${i === list.length - 1 ? ' last' : ''}${state.purchased(p) ? ' purchased' : ''}`}><PostCard post={p} showSource={false} canReact={!p.__locked_catalog} /></div>)}
      <div ref={sentinel} class="feed-end" />
      </div>
      <PubBar pub={pub} bookmarked={state.bookmarked} canManage={canManage} canSubmit={state.contributes} onCreate={create} />
    </div>
  );
}
