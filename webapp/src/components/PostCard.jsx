import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { postLatestTime, relativeTime, compactCount, previewText, listImageUrls, isCompleted } from '../format.js';
import { Avatar } from './Avatar.jsx';
import { MediaGrid } from './MediaGrid.jsx';
import { Icon } from '../icons.jsx';
import { go } from '../router.js';
import { session, loginUrl } from '../sb.js';
import { toggleLike, toggleBookmark } from '../feed.js';
import { openedPosts, isViewed, onPostPatch } from '../store.js';
import { needsTranslation, translationByDefault, translate } from '../translate.js';

const isAdminRole = role => role === 'admin' || role === 'super_admin';

export function Metrics({ post, onChange, compact = false }) {
  const act = (fn, flag, count) => async e => {
    e.stopPropagation();
    if (!session()) { location.href = loginUrl(); return; }
    const was = !!post[flag];
    const before = post[count] || 0;
    onChange({ ...post, [flag]: !was, [count]: Math.max(0, before + (was ? -1 : 1)) });
    try { await fn(post); } catch (_) { onChange({ ...post, [flag]: was, [count]: before }); }
  };
  // AppPostMetrics: an active metric is black, its number bold.
  const viewed = !!session() && (post.__is_viewed || isViewed(post));
  const icon = compact ? 16 : 19;
  return (
    <div class={`metrics${compact ? ' compact' : ''}`}>
      <span class={`metric${viewed ? ' on' : ''}`}><Icon name={viewed ? 'visibility' : 'visibilityOutlined'} size={icon} color={viewed ? '#000' : '#757575'} />{compactCount(post.view_count)}</span>
      <button class={`metric${post.__is_liked ? ' on' : ''}`} onClick={act(toggleLike, '__is_liked', 'like_count')} aria-label="Like">
        <Icon name={post.__is_liked ? 'favorite' : 'favoriteBorder'} size={icon} color={post.__is_liked ? '#000' : '#757575'} />{compactCount(post.like_count)}
      </button>
      <button class={`metric${post.__is_tracked ? ' on' : ''}`} onClick={act(toggleBookmark, '__is_tracked', 'track_count')} aria-label="Bookmark">
        <Icon name={post.__is_tracked ? 'bookmark' : 'bookmarkBorder'} size={icon} color={post.__is_tracked ? '#000' : '#757575'} />{compactCount(post.track_count)}
      </button>
    </div>
  );
}

// list_preview_translation.dart previewPart: only what a row can show is
// translated (about 800 characters, cut at a sentence), never the whole body.
function previewPart(text, limit = 800) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const end = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '), cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'));
  return end > limit / 2 ? cut.slice(0, end + 1).trimEnd() : cut;
}

// Item 188: "Original / Translation" on list rows. The title, the preview
// and the newest follow-up's preview are translated together; which shows
// first follows Language and Translation, as in the app.
function useRowTranslation(post, preview, followUpText) {
  const title = String(post.title || '');
  const part = previewPart(preview || '');
  const foreign = needsTranslation(`${title}\n${part}`);
  const [original, setOriginal] = useState(!translationByDefault());
  const [tr, setTr] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!foreign || original || tr) return;
    let live = true;
    setBusy(true);
    Promise.all([title ? translate(title) : '', part ? translate(part) : '', followUpText ? translate(previewPart(followUpText)) : ''])
      .then(([tt, tx, tf]) => live && setTr({ title: tt, text: tx, follow: tf }))
      .catch(() => live && setOriginal(true)).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [foreign, original, post.id]);
  const shows = foreign && !original && tr;
  return {
    foreign, busy, original: !shows,
    toggle: e => { e.stopPropagation(); setOriginal(!!shows); },
    title: shows && tr.title.trim() ? tr.title : title,
    text: shows && tr.text.trim() ? tr.text : preview,
    follow: shows && tr.follow.trim() ? tr.follow : followUpText,
  };
}

// ui_post_list_items.dart: AppReportPostListItem / AppDailyPostListItem.
// `onMenu`: long press (or right click), on the author's own profile.
export function PostCard({ post: initial, pinned = false, latestTime = false, onMenu }) {
  const [post, setPost] = useState(initial);
  useEffect(() => onPostPatch((id, patch) => { if (id === String(initial.id)) setPost(p => ({ ...p, ...patch })); }), [initial.id]);
  const daily = post.post_type === 'daily';
  const preview = previewText(post.content);
  const media = daily ? listImageUrls(post) : (post.cover_image_url && !post.cover_image_deleted ? [post.cover_image_url] : []);
  const open = () => { openedPosts.set(post.id, post); go(`/post/${post.id}`); };
  const author = e => { e.stopPropagation(); if (post.author_id) go(`/user/${post.author_id}`); };
  const followUp = post.latest_follow_up && typeof post.latest_follow_up === 'object' ? post.latest_follow_up : null;
  const done = isCompleted(post);
  const tr = useRowTranslation(post, preview, followUp?.content ? previewText(followUp.content) : '');
  const press = useRef(null);
  const hold = onMenu ? {
    onContextMenu: e => { e.preventDefault(); if (press.current) clearTimeout(press.current.timer); press.current = null; onMenu(post); },
    onTouchStart: e => { const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; onMenu(post); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  } : {};
  return (
    <article class={`card${onMenu ? ' holdable' : ''}`} onClick={open} {...hold}>
      <header class={`card-head${daily ? ' daily' : ''}`}>
        <Avatar url={post.author_avatar_url} admin={isAdminRole(post.author_role)} onClick={author} />
        <div class="card-who">
          <span class="card-name" onClick={author}>{post.author_nickname || t('anonymousAuthor')}</span>
          <span class="card-meta">
            {relativeTime(latestTime ? postLatestTime(post) : post.created_at)}
            {!daily && <span class={`card-status${done ? ' done' : ''}`}>{done ? t('finished') : t('unfinished')}</span>}
            {tr.foreign && <button class="card-translate" onClick={tr.toggle}>{tr.busy ? <span class="spinner small" /> : t(tr.original ? 'showTranslation' : 'showOriginal')}</button>}
          </span>
        </div>
        {pinned && <span class="card-pin"><Icon name="pushPin" size={16} color="#bb69fb" /></span>}
      </header>
      {!daily && <h2 class="card-title">{tr.title || t('noTitle')}</h2>}
      {preview && <p class={`card-text${media.length ? ' with-media' : ''}${daily ? ' daily' : ''}`}>{tr.text}</p>}
      {followUp && followUp.content && <p class="card-follow">{tr.follow}</p>}
      {media.length > 0 && <div class="card-media"><MediaGrid urls={media} /></div>}
      <Metrics post={post} onChange={setPost} />
    </article>
  );
}
