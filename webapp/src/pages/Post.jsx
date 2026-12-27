import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session, loginUrl } from '../sb.js';
import { lang } from '../i18n.js';
import { relativeTime, dateTime } from '../format.js';
import { bodyHtml, layoutGallery, tagHref } from '../markdown.js';
import { hashtagsIn, originalHashtag } from '../editorTools.js';
import { loadVerdicts, mediaView } from '../media.js';
import { Avatar } from '../components/Avatar.jsx';
import { Icon } from '../icons.jsx';
import { TranslatedBody } from '../components/Translated.jsx';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { needsTranslation, translationByDefault, translate } from '../translate.js';
import { go, hashQuery } from '../router.js';
import { toggleLike, toggleBookmark } from '../feed.js';
import '../markdown.css';
import { openedPosts, recordVisit, patchPost } from '../store.js';
import { ActionSheet } from '../components/ActionSheet.jsx';
import { ask } from '../components/dialogs.jsx';
import { confirmAndDelistPost } from '../postActions.js';
import { TocList, headingsOf } from '../components/Toc.jsx';
import { openReport } from './Report.jsx';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';

const isAdminRole = role => role === 'admin' || role === 'super_admin';
const COMMENT_SELECT = '*, profiles!comments_user_id_fkey(nickname, avatar_url, id, role), reply_to_user:profiles!comments_reply_to_user_id_fkey(nickname, avatar_url, id, role)';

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
function Body({ content, original, onHeadings }) {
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
  return <div class="post-body" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
}

function heatSort(list, all) {
  const replies = id => all.filter(c => c.parent_comment_id === id).length;
  return [...list].sort((a, b) => ((b.like_count || 0) + replies(b.id)) - ((a.like_count || 0) + replies(a.id)));
}

const IMG_RE = /!\[[^\]]*\]\(([^)]+)\)/g;
const MEDIA_RE = /!\[[^\]]*\]\(([^)]+)\)|<!--video:([^>\s]+)-->/g;
const LINK_RE = /\[🔗\s?([^\]]*)\]\(([^)]+)\)/g;
const commentMediaUrls = text => [...String(text || '').matchAll(MEDIA_RE)].map(m => m[1] || m[2]);

// post_detail_comments.dart: avatar, grey bubble (name + text), media row,
// then time · Reply · heart; replies 40 px in, joined by the thread line.
function Comment({ c, all, depth = 0, onReply, onLike, onMenu, uid }) {
  const isReply = depth > 0;
  const name = c.profiles?.nickname || t('user');
  const raw = String(c.content || '');
  const media = [...raw.matchAll(MEDIA_RE)].map(m => ({ url: m[1] || m[2], video: !!m[2] })).filter(m => mediaView(m.url) !== 'hidden');
  const files = [...raw.matchAll(LINK_RE)].map(m => ({ name: m[1], href: m[2] }));
  const text = raw.replace(IMG_RE, '').replace(/<!--video:[^>\s]+-->/g, '').replace(LINK_RE, '').trim();
  const hasWords = /[\p{L}\p{N}]/u.test(text);
  const foreign = hasWords && needsTranslation(text);
  const [original, setOriginal] = useState(() => !translationByDefault());
  const [translated, setTranslated] = useState(null);
  useEffect(() => {
    if (!foreign || original || translated !== null) return;
    let live = true;
    translate(text).then(v => live && setTranslated(v)).catch(() => live && setOriginal(true));
    return () => { live = false; };
  }, [foreign, original]);
  const shown = original || translated === null ? text : translated;
  const replyTo = c.reply_to_user_id && c.reply_to_user?.nickname ? `@${c.reply_to_user.nickname}  ` : '';

  const children = isReply ? [] : all.filter(r => r.parent_comment_id === c.id);
  const [count, setCount] = useState(2);
  const collapsible = children.length > 2;
  const displayed = collapsible ? Math.min(count, children.length) : children.length;
  const expanded = count > 2;

  // The thread line: measured like the app (_MeasuredCommentThreadPainter).
  const root = useRef(null), avatar = useRef(null), control = useRef(null), replyRefs = useRef([]);
  const [lines, setLines] = useState('');
  useLayoutEffect(() => {
    if (isReply || !displayed) { setLines(''); return; }
    const measure = () => {
      const r = root.current?.getBoundingClientRect();
      const a = avatar.current?.getBoundingClientRect();
      if (!r || !a) return;
      const x = a.left + a.width / 2 - r.left, y0 = a.top + a.height / 2 - r.top;
      const targets = replyRefs.current.slice(0, displayed).filter(Boolean).map(el => { const b = el.getBoundingClientRect(); return [b.left - r.left + 17, b.top - r.top + 17, 18]; });
      if (control.current) { const b = control.current.getBoundingClientRect(); targets.push([b.left - r.left, b.top - r.top + 8, 3]); }
      if (!targets.length) return;
      const end = targets[targets.length - 1][1];
      let d = `M${x} ${y0 + 20}L${x} ${end - 11}`;
      for (const [tx, ty, inset] of targets) d += `M${x} ${ty - 11}Q${x} ${ty} ${x + 8} ${ty}L${tx - inset} ${ty}`;
      setLines(d);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root.current);
    return () => ro.disconnect();
  }, [displayed, collapsible, expanded]);

  // Long press (or right click) opens the comment's sheet, as in the app.
  const press = useRef(null);
  const menu = e => { e.preventDefault(); e.stopPropagation(); if (press.current) clearTimeout(press.current.timer); press.current = null; onMenu(c); };
  const hold = {
    onContextMenu: menu,
    onTouchStart: e => { e.stopPropagation(); const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; onMenu(c); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  };

  return (
    <div class={`c${isReply ? ' reply' : ''}`} ref={root}>
      {lines && <svg class="c-lines" aria-hidden="true"><path d={lines} /></svg>}
      <div class="c-row" {...hold}>
        <span ref={avatar} class="c-avatar"><Avatar url={c.profiles?.avatar_url} size={isReply ? 34 : 38} admin={isAdminRole(c.profiles?.role)} onClick={() => c.user_id && go(`/user/${c.user_id}`)} /></span>
        <div class="c-main">
          <div class="c-bubble">
            <div class="c-name">{name}</div>
            {(replyTo || shown) && <div class="c-text">{replyTo}{shown}</div>}
            {files.length > 0 && <div class="c-files">{files.map(f => <a key={f.href} class="cloud-link" href={f.href} target="_blank" rel="noopener">🔗{f.name}</a>)}</div>}
            {c.review_failed && c.user_id === uid && <span class="violation-mark inside">!</span>}
          </div>
          {media.length > 0 && (
            <div class="c-media">
              {media.map(m => m.video
                ? <video key={m.url} src={m.url} controls preload="metadata" playsInline />
                : <a key={m.url} href={m.url} target="_blank" rel="noopener"><img src={m.url} alt="" loading="lazy" /></a>)}
            </div>
          )}
          <div class="c-actions">
            {foreign && <button onClick={() => setOriginal(o => !o)}>{original ? t('showTranslation') : t('showOriginal')}</button>}
            <span>{relativeTime(c.created_at)}</span>
            <span class="spacer" />
            <button class="c-reply-btn" onClick={() => onReply(c)}>{t('reply')}</button>
            <button class={`c-like${c.__liked ? ' on' : ''}`} onClick={() => onLike(c)} aria-label="Like">
              <Icon name={c.__liked ? 'favorite' : 'favoriteBorder'} size={14} />{c.like_count > 0 && <span>{c.like_count}</span>}
            </button>
          </div>
        </div>
      </div>
      {displayed > 0 && (
        <div class="c-replies">
          {children.slice(0, displayed).map((r, i) => (
            <div key={r.id} ref={el => { replyRefs.current[i] = el; }}>
              <Comment c={r} all={all} depth={1} onReply={onReply} onLike={onLike} onMenu={onMenu} uid={uid} />
            </div>
          ))}
        </div>
      )}
      {collapsible && (
        <div class="c-expand" ref={control}>
          {!expanded
            ? <button onClick={() => setCount(Math.min(7, children.length))}>{t('expandReplies', { count: children.length - displayed })}</button>
            : <>
                {displayed < children.length && <button onClick={() => setCount(Math.min(displayed + 5, children.length))}>{t('expandReplies', { count: children.length - displayed })}</button>}
                <button onClick={() => setCount(2)}>{t('collapse')}</button>
              </>}
        </div>
      )}
    </div>
  );
}

// l10n: listAllAction unpublishAll backToDraftsDesc backToDraftsDescPost retryAction applyCompletion cancelCompletion completionApplied
const EMOJIS = ['😀', '😂', '🥹', '😍', '😢', '😡', '👍'];

export default function Post({ id }) {
  const [post, setPost] = useState(() => {
    const p = openedPosts.get(id);
    return p ? { ...p, author: { nickname: p.author_nickname, avatar_url: p.author_avatar_url, role: p.author_role } } : null;
  });
  const [shared, setShared] = useState(null);
  const [failed, setFailed] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentsReady, setCommentsReady] = useState(false);
  const [sort, setSort] = useState('hot');
  const [sortOpen, setSortOpen] = useState(false);
  const [following, setFollowing] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [commentMenu, setCommentMenu] = useState(null);
  // The headings by text: the main text's, then each follow-up's.
  const [found, setFound] = useState({});
  const collect = key => list => setFound(f => ({ ...f, [key]: list }));
  const [tocOpen, setTocOpen] = useState(false);
  const [delisted, setDelisted] = useState(false);
  const [completion, setCompletion] = useState({ loaded: false, failed: false, pendingId: null, mine: false, approved: false });
  const [applying, setApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [focused, setFocused] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState([]); // images added from Cloud Service
  const attachments = useRef(new Map()); // "🔗image" label in the input → its Markdown
  const bar = useRef(null);
  const uid = session()?.user?.id || null;
  const input = useRef(null);
  const commentsRef = useRef(null);
  const toComments = useRef(hashQuery().get('to') === 'comments');
  const [jump] = useState(() => toComments.current);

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
    loadComments();
    return () => { live = false; };
  }, [id]);

  async function loadComments() {
    const { data } = await sb.from('comments').select(COMMENT_SELECT).eq('post_id', id).order('created_at', { ascending: true });
    let list = (data || []).filter(c => c.review_failed !== true || c.user_id === uid);
    if (uid && list.length) {
      const { data: liked } = await sb.from('comment_likes').select('comment_id').eq('user_id', uid).in('comment_id', list.map(c => c.id));
      const set = new Set((liked || []).map(r => r.comment_id));
      list = list.map(c => ({ ...c, __liked: set.has(c.id) }));
    }
    setComments(list);
    setCommentsReady(true);
    const urls = list.flatMap(c => commentMediaUrls(c.content));
    if (urls.length) loadVerdicts(urls).then(() => setComments(l => [...l]));
  }

  // Arriving from "Log in to comment" on a shared post: open at the
  // comments with the comment box ready, once the post and its comments
  // are on the page (pictures above may still change the height, so the
  // position is set again a moment later).
  useEffect(() => {
    if (!toComments.current || !post || !commentsReady) return;
    toComments.current = false;
    const place = () => commentsRef.current?.scrollIntoView({ block: 'start' });
    requestAnimationFrame(() => {
      place();
      if (uid) input.current?.focus({ preventScroll: true });
    });
    const again = setTimeout(place, 500);
    return () => clearTimeout(again);
  }, [post, commentsReady]);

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

  // The comment's long-press sheet: Reply, Delete (own), Report.
  const deleteComment = c => confirmThen(t('deleteComment'), t('deleteCommentConfirm'), t('delete'), async () => {
    const { error } = await sb.from('comments').delete().eq('id', c.id);
    if (error) { toast(t('deleteFailed')); return; }
    // Replies go with it (ON DELETE CASCADE).
    setComments(list => {
      const removed = new Set([c.id]);
      for (let grew = true; grew;) { grew = false; for (const x of list) if (!removed.has(x.id) && removed.has(x.parent_comment_id)) { removed.add(x.id); grew = true; } }
      if (replyTo && removed.has(replyTo.id)) setReplyTo(null);
      return list.filter(x => !removed.has(x.id));
    });
    toast(t('deleted'));
  }, true);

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

  async function likeComment(c) {
    if (requireLogin()) return;
    const was = !!c.__liked;
    setComments(list => list.map(x => x.id === c.id ? { ...x, __liked: !was, like_count: Math.max(0, (x.like_count || 0) + (was ? -1 : 1)) } : x));
    const { error } = was
      ? await sb.from('comment_likes').delete().eq('user_id', uid).eq('comment_id', c.id)
      : await sb.from('comment_likes').insert({ user_id: uid, comment_id: c.id });
    if (error && error.code !== '23505') setComments(list => list.map(x => x.id === c.id ? c : x));
  }

  async function send(e) {
    e?.preventDefault();
    if (requireLogin()) return;
    let text = draft;
    attachments.current.forEach((markdown, label) => { text = text.replace(label, markdown); });
    text = text.trim();
    if (!text) return;
    const row = { post_id: id, user_id: uid, content: text };
    if (replyTo) {
      row.parent_comment_id = replyTo.parent_comment_id || replyTo.id;
      if (replyTo.parent_comment_id) row.reply_to_user_id = replyTo.user_id;
    }
    const before = { draft, pending, labels: new Map(attachments.current) };
    setDraft(''); setReplyTo(null); setPending([]); setEmojiOpen(false);
    attachments.current = new Map();
    input.current?.blur();
    const { error } = await sb.from('comments').insert(row);
    if (error) {
      setDraft(before.draft); setPending(before.pending); attachments.current = before.labels;
      toast(restrictionMessage(error) || t('publishRetry'));
      return;
    }
    loadComments();
  }

  // Text goes in where the cursor is (emoji, "🔗image" labels).
  const insertText = value => {
    const el = input.current;
    const at = el && el.selectionStart != null ? el.selectionStart : draft.length;
    const next = draft.slice(0, at) + value + draft.slice(at);
    setDraft(next);
    requestAnimationFrame(() => { if (!el) return; el.focus(); el.setSelectionRange(at + value.length, at + value.length); });
  };
  const addImages = urls => {
    setPicking(false);
    const labels = urls.map(url => {
      let label = '🔗image', n = 2;
      while (attachments.current.has(label)) label = `🔗image (${n++})`;
      attachments.current.set(label, `![](${url})`);
      return label;
    });
    setPending(p => [...p, ...urls.filter(u => !p.includes(u))]);
    insertText(labels.join(' '));
  };
  const removeImage = url => {
    setPending(p => p.filter(u => u !== url));
    let text = draft.replace(`![](${url})`, '');
    attachments.current.forEach((markdown, label) => {
      if (markdown === `![](${url})`) { text = text.replace(label, ''); attachments.current.delete(label); }
    });
    setDraft(text);
  };
  const reply = c => { if (requireLogin()) return; setReplyTo(c); setEmojiOpen(false); setTimeout(() => input.current?.focus(), 0); };

  // A click outside the bar ends the input (_exitCommentInput).
  useEffect(() => {
    if (!emojiOpen) return;
    const off = e => { if (!bar.current?.contains(e.target)) setEmojiOpen(false); };
    addEventListener('mousedown', off);
    return () => removeEventListener('mousedown', off);
  }, [emojiOpen]);

  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!post) return <div class="page-loading"><span class="spinner" /></div>;

  const content = shared?.content ?? post.content;
  const locked = shared?.locked === true || post.is_locked === true;
  const isDaily = post.post_type === 'daily';
  const newest = (a, b) => String(b.created_at).localeCompare(String(a.created_at));
  const top = comments.filter(c => !c.parent_comment_id);
  const minePart = c => c.user_id === uid || comments.some(r => r.parent_comment_id === c.id && r.user_id === uid);
  const ordered = sort === 'latest' ? [...top].sort(newest) : sort === 'mine' ? top.filter(minePart).sort(newest) : heatSort(top, comments);
  const updates = Array.isArray(shared?.updates) ? shared.updates : [];
  const author = post.author || {};
  const sortLabel = { hot: t('hot'), latest: t('latest'), mine: t('onlyMine') };
  const own = !!uid && post.author_id === uid;
  const active = focused || emojiOpen;
  const keepFocus = e => e.preventDefault();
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
        <TranslatedBody content={content} Body={Body} onHeadings={collect('main')}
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
                <section class="post-update">
                  <div class="post-update-time">{dateTime(u.created_at)}</div>
                  {u.locked ? <div class="locked-note">{t('webPaidContentNotice')}</div> : <Body content={u.content} onHeadings={collect(u.id)} />}
                </section>
                {i < updates.length - 1 && <div class="full-rule" />}
              </div>
            ))}
          </section>
        )}
      </article>
      <section class={`comments${jump ? ' jump' : ''}`} ref={commentsRef}>
        <div class="comments-head">
          <h2>{t('comment')}</h2>
          <span class="spacer" />
          <div class="sort-menu">
            <button class="sort-btn" onClick={() => setSortOpen(o => !o)}>{sortLabel[sort]}<Icon name="keyboardArrowDown" size={18} /></button>
            {sortOpen && (
              <div class="popup">
                {['hot', 'latest', 'mine'].map(k => <button key={k} class={k === sort ? 'on' : ''} onClick={() => { setSort(k); setSortOpen(false); }}>{sortLabel[k]}</button>)}
              </div>
            )}
          </div>
        </div>
        {!ordered.length
          ? <p class="comments-empty">{t('noMoreContent')}</p>
          : ordered.map(c => <Comment key={c.id} c={c} all={comments} onReply={reply} onLike={likeComment} onMenu={setCommentMenu} uid={uid} />)}
      </section>
      {copied && <div class="toast">{t('linkCopied')}</div>}
      {/* The comment input in the bottom bar (the app's input menu): Like and
          Bookmark beside it; while typing, emoji and Cloud Service. */}
      <div class="comment-bar" ref={bar}>
        {active && pending.length > 0 && (
          <div class="cb-previews">
            {pending.map(url => (
              <span class="cb-thumb" key={url}>
                <img src={url} alt="" />
                <button type="button" aria-label={t('delete')} onMouseDown={keepFocus} onClick={() => removeImage(url)}><Icon name="close" size={13} color="#fff" /></button>
              </span>
            ))}
          </div>
        )}
        {active && emojiOpen && (
          <div class="cb-emoji">
            {EMOJIS.map(e => <button key={e} type="button" onMouseDown={keepFocus} onClick={() => insertText(e)}>{e}</button>)}
          </div>
        )}
        <form class="cb-row" onSubmit={send}>
          <div class="cb-field">
            <input ref={input} value={draft} placeholder={t('writeComment')} enterkeyhint="send"
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onInput={e => setDraft(e.currentTarget.value)} />
          </div>
          {active
            ? <>
                <button type="button" class="cb-btn" aria-label="Emoji" onMouseDown={keepFocus} onClick={() => setEmojiOpen(o => !o)}><Icon name="emojiOutlined" size={21} color="#bb69fb" /></button>
                <button type="button" class="cb-btn" aria-label={t('cloudStorage')} onMouseDown={keepFocus} onClick={() => setPicking(true)}><Icon name="cloudOutlined" size={21} color="#bb69fb" /></button>
              </>
            : <>
                <button type="button" class="cb-btn" aria-label="Like" onClick={() => interact(toggleLike, '__is_liked', 'like_count')}><Icon name={post.__is_liked ? 'favorite' : 'favoriteBorder'} size={20} color={post.__is_liked ? '#bb69fb' : '#000'} /></button>
                <button type="button" class="cb-btn" aria-label="Bookmark" onClick={() => interact(toggleBookmark, '__is_tracked', 'track_count')}><Icon name={post.__is_tracked ? 'bookmark' : 'bookmarkBorder'} size={20} color={post.__is_tracked ? '#bb69fb' : '#000'} /></button>
              </>}
          {draft.trim() && <button type="submit" class="cb-btn" aria-label={t('send')} onMouseDown={keepFocus}><Icon name="arrowUp" size={21} color="#bb69fb" /></button>}
        </form>
      </div>
      {picking && <CloudPicker max={9} onClose={() => setPicking(false)} onPick={addImages} />}
      {commentMenu && (
        <ActionSheet onClose={() => setCommentMenu(null)} options={[
          { label: t('reply'), onClick: () => reply(commentMenu) },
          commentMenu.user_id === uid && { label: t('deleteComment'), onClick: () => deleteComment(commentMenu) },
          { label: t('reportComment'), onClick: () => openReport('comment', commentMenu.id, commentMenu.content) },
        ]} />
      )}
    </div>
  );
}
