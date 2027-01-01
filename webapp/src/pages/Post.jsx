import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session, loginUrl } from '../sb.js';
import { lang } from '../i18n.js';
import { dateTime } from '../format.js';
import { bodyHtml, layoutGallery, tagHref } from '../markdown.js';
import { hashtagsIn, originalHashtag } from '../editorTools.js';
import { PLUGIN_RE, readPlugin } from '../editorFormat.js';
import { loadVerdicts, mediaView } from '../media.js';
import { Avatar } from '../components/Avatar.jsx';
import { Icon } from '../icons.jsx';
import { TranslatedBody } from '../components/Translated.jsx';
import { CommentArea, useComments } from '../components/Comments.jsx';
import { PluginFrame } from '../components/PluginFrame.jsx';
import { go, hashQuery } from '../router.js';
import { toggleLike, toggleBookmark } from '../feed.js';
import '../markdown.css';
import { openedPosts, recordVisit, patchPost } from '../store.js';
import { ask } from '../components/dialogs.jsx';
import { confirmAndDelistPost } from '../postActions.js';
import { TocList, headingsOf } from '../components/Toc.jsx';
import { openReport } from './Report.jsx';
import { toast } from '../ui.js';

const isAdminRole = role => role === 'admin' || role === 'super_admin';

// Pictures and Cloud links readers may not see are left out; the owner's
// rejected ones carry the red mark (post.html applyMediaVerdicts).
async function applyVerdicts(root) {
  const galleries = [...root.querySelectorAll('.gallery')];
  const imgs = [...root.querySelectorAll('img.body-image')];
  const links = [...root.querySelectorAll('a.cloud-link')];
  const urls = [...imgs.map(n => n.getAttribute('src')), ...links.map(n => n.getAttribute('href')), ...galleries.flatMap(g => JSON.parse(g.dataset.urls || '[]'))].filter(Boolean);
  if (!urls.length) { galleries.forEach(layoutGallery); return; }
  await loadVerdicts(urls);
  for (const g of galleries) {
    g.dataset.urls = JSON.stringify(JSON.parse(g.dataset.urls || '[]').filter(u => mediaView(u) !== 'hidden'));
    layoutGallery(g);
  }
  for (const node of [...imgs, ...links]) {
    const url = node.getAttribute('src') || node.getAttribute('href');
    const view = mediaView(url);
    if (view === 'hidden') node.remove();
    else if (view === 'marked') {
      const mark = document.createElement('span');
      mark.className = 'violation-mark';
      mark.textContent = '!';
      node.after(mark);
    }
  }
}

// `original`: the author's text when `content` may be its translation. A tag
// the translation changed still opens the author's own tag.
// `onHeadings`: gets the headings of the text shown, for the contents list.
function Body({ content, original, onHeadings, postId, updateId }) {
  const ref = useRef(null);
  const html = useMemo(() => bodyHtml(content || ''), [content]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll('img.body-image').forEach(img => globalThis.SheSayPictures.keep(img, () => img.remove()));
    if (original && original !== content) {
      root.querySelectorAll('a.md-hashtag').forEach(a => {
        const [tag] = hashtagsIn(a.textContent);
        if (tag) a.setAttribute('href', tagHref(originalHashtag(tag, content, original)));
      });
    }
    applyVerdicts(root);
    onHeadings?.(headingsOf(root));
  }, [html, original]);
  // The plugins in their places; their texts, when one can't be read.
  useEffect(() => {
    const places = [...(ref.current?.querySelectorAll('.plugin') || [])];
    places.forEach(place => {
      const [m] = place.dataset.plugin.matchAll(PLUGIN_RE), block = m && readPlugin(m[1], m[2]);
      render(block ? <PluginFrame mode="view" block={block} postId={postId} updateId={updateId} /> : <div class="plugin-texts">{m?.[2]}</div>, place);
    });
    // After the page itself has gone: Preact can't take down one tree inside another.
    return () => { setTimeout(() => places.forEach(place => render(null, place))); };
  }, [html]);
  return <div class="post-body" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
}

// l10n: listAllAction unpublishAll backToDraftsDesc backToDraftsDescPost retryAction applyCompletion cancelCompletion completionApplied
export default function Post({ id }) {
  const MainBody = useMemo(() => props => <Body {...props} postId={id} />, [id]);
  const [post, setPost] = useState(() => {
    const p = openedPosts.get(id);
    // Only the start of its text came with the list: it waits for the whole.
    return p && !p.__content_cut ? { ...p, author: { nickname: p.author_nickname, avatar_url: p.author_avatar_url, role: p.author_role } } : null;
  });
  const [shared, setShared] = useState(null);
  const [failed, setFailed] = useState(false);
  const [following, setFollowing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The headings by text: the main text's, then each follow-up's.
  const [found, setFound] = useState({});
  const collect = key => list => setFound(f => ({ ...f, [key]: list }));
  const [tocOpen, setTocOpen] = useState(false);
  const [delisted, setDelisted] = useState(false);
  const [completion, setCompletion] = useState({ loaded: false, failed: false, pendingId: null, mine: false, approved: false });
  const [applying, setApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const uid = session()?.user?.id || null;
  const [jump] = useState(() => hashQuery().get('to') === 'comments');
  const comments = useComments({ post_id: id });
  // Opened by a list row's follow-up: the page starts at that follow-up.
  const [toUpdate] = useState(() => hashQuery().get('update'));
  const arrived = useRef(false);
  useEffect(() => {
    if (!toUpdate || arrived.current || !shared) return;
    arrived.current = true;
    document.querySelector(`[data-update="${CSS.escape(toUpdate)}"]`)?.scrollIntoView();
  }, [shared]);

  useEffect(() => {
    let live = true;
    (async () => {
      const [bundle, share] = await Promise.all([
        sb.rpc('get_feed_posts_bundle', { p_ids: [id] }),
        sb.rpc('get_shared_post', { target_post_id: id }),
      ]);
      if (!live) return;
      const row = Array.isArray(bundle.data) ? bundle.data[0] : null;
      if (!row && !share.data) { setFailed(true); return; }
      setPost(row ? { ...row, author: row.__author || {} } : { id, title: share.data.title, author: { nickname: share.data.author_name } });
      setShared(share.data || null);
      setDelisted((row?.master_status ?? row?.status) === 'delisted');
      document.title = `${(row?.title || share.data?.title || 'SheSay')} · SheSay`;
      // A view counts once per reader on this browser, and again after a
      // newer follow-up (ViewedPosts.recordVisit).
      if (row) {
        // The lists behind this page show the server's numbers too.
        const fresh = { view_count: row.view_count, like_count: row.like_count, track_count: row.track_count, __is_liked: !!row.__is_liked, __is_tracked: !!row.__is_tracked, __is_viewed: true };
        if (recordVisit(row)) {
          sb.rpc('increment_view_count', { post_id: id }).then(({ error }) => {
            if (error) { patchPost(id, fresh); return; }
            const view_count = (Number(row.view_count) || 0) + 1;
            patchPost(id, { ...fresh, view_count });
            if (live) setPost(p => p && ({ ...p, view_count, __is_viewed: true }));
          });
        } else patchPost(id, fresh);
      }
      if (uid && row?.author_id) {
        const { data } = await sb.from('follows').select('author_id').eq('follower_id', uid).eq('author_id', row.author_id).maybeSingle();
        if (live) setFollowing(!!data);
      }
    })().catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [id]);

  const requireLogin = () => { if (!uid) { location.href = loginUrl(); return true; } return false; };

  // The author's ⋯ items (post_detail_page.dart _postMenuButton).
  const reloadUpdates = () => sb.rpc('get_shared_post', { target_post_id: id }).then(({ data }) => { if (data) setShared(data); });
  async function loadCompletion() {
    const { data, error } = await sb.from('completion_applications').select('id,status,user_id').eq('post_id', id).order('created_at', { ascending: false }).limit(20);
    if (error) { setCompletion(c => ({ ...c, loaded: false, failed: true })); toast(t('loadFailed')); return false; }
    const mine = r => r.user_id == null || r.user_id === uid;
    const pending = data.filter(r => r.status === 'pending');
    const row = pending.find(mine) || pending[0];
    setCompletion({ loaded: true, failed: false, pendingId: row?.id || null, mine: !!row && mine(row), approved: data.some(r => r.status === 'approved') });
    return true;
  }
  useEffect(() => { if (uid && post?.author_id === uid && post.post_type === 'report') loadCompletion(); }, [post?.author_id]);
  const confirmThen = async (title, message, confirmLabel, run, danger = false) => { if (await ask({ title, message, confirmLabel, danger })) await run(); };
  async function listAll() {
    const { error } = await sb.rpc('list_post_all', { target_post_id: id });
    if (error) { toast(t('listFailed')); return; }
    setDelisted(false); reloadUpdates(); toast(t('listedStatus'));
  }
  const delistAll = async () => { if (await confirmAndDelistPost(post)) go(`/user/${uid}`); };
  const archiveLatest = () => {
    const list = Array.isArray(shared?.updates) ? shared.updates : [];
    if (!list.length) { toast(t('noDelistable')); return; }
    const latest = list[list.length - 1];
    confirmThen(t('unpublishLatest'), t('unpublishLatestDesc'), t('confirmDelist'), async () => {
      const { error } = await sb.from('post_updates').update({ status: 'delisted' }).eq('id', latest.id);
      if (error) { toast(t('opFailed')); return; }
      reloadUpdates();
    }, true);
  };
  const revokeCompletion = () => confirmThen(t('revokeCompletion'), t('revokeCompletionDesc'), t('confirm'), async () => {
    setApplying(true);
    const { error } = await sb.rpc('revoke_post_completion', { target_post_id: id });
    setApplying(false);
    if (error) { toast(t('opFailed')); return; }
    setPost(p => ({ ...p, completed_at: null }));
    setCompletion(c => ({ ...c, approved: false, pendingId: null, mine: false, loaded: true, failed: false }));
    toast(t('completionRevoked'));
  });
  const cancelCompletion = () => confirmThen(t('cancelCompletion'), t('cancelCompletionDesc'), t('confirm'), async () => {
    setApplying(true);
    const { data, error } = await sb.from('completion_applications').delete().eq('id', completion.pendingId).eq('user_id', uid).eq('status', 'pending').select('id');
    setApplying(false);
    if (error || !data?.length) { await loadCompletion(); toast(t('opFailed')); return; }
    setCompletion(c => ({ ...c, pendingId: null, mine: false }));
    toast(t('completionCancelled'));
  });
  const applyCompletion = () => confirmThen(t('applyCompletion'), t('applyCompletionDesc'), t('submitAction'), async () => {
    setApplying(true);
    const { data, error } = await sb.from('completion_applications').insert({ post_id: id, user_id: uid, status: 'pending' }).select('id').single();
    setApplying(false);
    if (error) {
      if (error.code === '23505' && await loadCompletion()) toast(t('completionApplied'));
      else toast(t('opFailed'));
      return;
    }
    setCompletion(c => ({ ...c, pendingId: data.id, mine: true }));
    toast(t('completionApplied'));
  });
  const share = () => { navigator.clipboard?.writeText(`https://shesayllc.com/post.html?id=${id}`); setCopied(true); setTimeout(() => setCopied(false), 1500); };

  async function interact(fn, flag, count) {
    if (requireLogin()) return;
    const was = !!post[flag], before = post[count] || 0;
    const on = { [flag]: !was, [count]: Math.max(0, before + (was ? -1 : 1)) }, off = { [flag]: was, [count]: before };
    setPost(p => ({ ...p, ...on }));
    patchPost(id, on);
    try { await fn(post); } catch (_) { setPost(p => ({ ...p, ...off })); patchPost(id, off); }
  }

  async function follow() {
    if (requireLogin() || !post.author_id) return;
    const was = following;
    setFollowing(!was);
    const q = sb.from('follows');
    const { error } = was
      ? await q.delete().eq('follower_id', uid).eq('author_id', post.author_id)
      : await q.insert({ follower_id: uid, author_id: post.author_id });
    if (error && error.code !== '23505') setFollowing(was);
  }

  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!post) return <div class="page-loading"><span class="spinner" /></div>;

  const content = shared?.content ?? post.content;
  const locked = shared?.locked === true || post.is_locked === true;
  const isDaily = post.post_type === 'daily';
  const updates = Array.isArray(shared?.updates) ? shared.updates : [];
  const author = post.author || {};
  const own = !!uid && post.author_id === uid;
  const goAuthor = () => post.author_id && go(`/user/${post.author_id}`);

  const isReport = post.post_type === 'report';
  const canApply = own && isReport && !delisted && !completion.approved && !post.completed_at;
  const canRevoke = own && isReport && !delisted && (!!post.completed_at || completion.approved);
  const c = completion;
  const postMenu = [
    ...(own ? [
      { label: t('addUpdate'), run: () => go(`/post/${id}/append`) },
      updates.length > 0 && { label: t('unpublishLatest'), run: archiveLatest },
      { label: t(delisted ? 'listAllAction' : 'unpublishAll'), run: delisted ? listAll : delistAll },
      canRevoke ? { label: t('revokeCompletion'), disabled: applying, run: revokeCompletion }
        : (c.pendingId || canApply) && {
          label: t(c.failed ? 'retryAction' : !c.loaded || !c.pendingId ? 'applyCompletion' : c.mine ? 'cancelCompletion' : 'completionApplied'),
          disabled: !(!applying && (c.failed || (c.loaded && !(c.pendingId && !c.mine)))),
          run: c.failed ? loadCompletion : !c.pendingId ? applyCompletion : cancelCompletion,
        },
    ] : []),
    { label: t('share'), run: share },
    { label: t('reportViolation'), run: () => openReport('post', id, post.title || shared?.title || content) },
  ].filter(Boolean);

  // _buildAuthorRow: avatar, nickname, Follow, ⋯ at the right.
  const authorRow = (
    <div class="post-author">
      <Avatar url={author.avatar_url} size={38} admin={isAdminRole(author.role)} onClick={goAuthor} />
      <button class="post-author-name" onClick={goAuthor}>{author.nickname || t('author')}</button>
      {post.author_id && !own && <button class={`follow-pill${following ? ' on' : ''}`} onClick={follow}>{following ? t('followed') : t('followShort')}</button>}
      <span class="spacer" />
      <div class="sort-menu">
        <button class="post-more" aria-label="More" onClick={() => setMenuOpen(o => !o)}><Icon name="more" size={21} color="#000" /></button>
        {menuOpen && (
          <div class="popup">
            {postMenu.map(m => <button key={m.label} disabled={m.disabled} onClick={() => { setMenuOpen(false); m.run(); }}>{m.label}</button>)}
          </div>
        )}
      </div>
    </div>
  );
  // _buildMetricsRow: views, likes, bookmarks, publish time.
  const metric = (icon, count, on) => <span class={`post-metric${on ? ' on' : ''}`}><Icon name={icon} size={13} />{count || 0}</span>;
  const headings = [found.main, ...(locked ? [] : updates).map(u => !u.locked && found[u.id])].flatMap(list => list || []);
  const metrics = (
    <div class="post-metrics">
      {metric('visibility', post.view_count, true)}
      {metric(post.__is_liked ? 'favorite' : 'favoriteBorder', post.like_count, !!post.__is_liked)}
      {metric(post.__is_tracked ? 'bookmark' : 'bookmarkBorder', post.track_count, !!post.__is_tracked)}
      <span class="post-time">{dateTime(post.published_at || post.created_at)}</span>
      {headings.length > 0 && <button class="toc-toggle" aria-expanded={tocOpen} onClick={() => setTocOpen(o => !o)}>{t(tocOpen ? 'collapseTableOfContents' : 'openTableOfContents')}</button>}
    </div>
  );

  return (
    <div class="post-page">
      <article class={`post${isDaily ? ' daily' : ''}`}>
        {isDaily && authorRow}
        <TranslatedBody content={content} Body={MainBody} onHeadings={collect('main')}
          between={<>{metrics}{headings.length > 0 && <TocList headings={headings} open={tocOpen} />}</>}
          title={!isDaily ? (post.title || shared?.title || '') : ''}
          Title={!isDaily ? (({ text }) => <h1 class="post-title">{text || t('noTitle')}</h1>) : null} />
        {locked && <div class="locked-note">{t('webPaidContentNotice')}</div>}
        {!isDaily && authorRow}
        {!locked && updates.length > 0 && (
          <section class="post-updates">
            <h2>{t('laterUpdates')}</h2>
            <div class="full-rule" />
            {updates.map((u, i) => (
              <div key={u.id}>
                <section class="post-update" data-update={u.id}>
                  <div class="post-update-time">{dateTime(u.created_at)}</div>
                  {u.locked ? <div class="locked-note">{t('webPaidContentNotice')}</div> : <Body content={u.content} postId={id} updateId={u.id} onHeadings={collect(u.id)} />}
                </section>
                {i < updates.length - 1 && <div class="full-rule" />}
              </div>
            ))}
          </section>
        )}
      </article>
      <CommentArea area={comments} title={t('comment')} jump={jump}>
        {/* Like and Bookmark beside the input (the app's input menu). */}
        <button type="button" class="cb-btn" aria-label="Like" onClick={() => interact(toggleLike, '__is_liked', 'like_count')}><Icon name={post.__is_liked ? 'favorite' : 'favoriteBorder'} size={20} color={post.__is_liked ? '#bb69fb' : '#000'} /></button>
        <button type="button" class="cb-btn" aria-label="Bookmark" onClick={() => interact(toggleBookmark, '__is_tracked', 'track_count')}><Icon name={post.__is_tracked ? 'bookmark' : 'bookmarkBorder'} size={20} color={post.__is_tracked ? '#bb69fb' : '#000'} /></button>
      </CommentArea>
      {copied && <div class="toast">{t('linkCopied')}</div>}
    </div>
  );
}
