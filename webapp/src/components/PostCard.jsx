import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { relativeTime, compactCount, previewText, listImageUrls, isCompleted } from '../format.js';
import { Avatar } from './Avatar.jsx';
import { MediaGrid } from './MediaGrid.jsx';
import { Icon } from '../icons.jsx';
import { go } from '../router.js';
import { session, loginUrl } from '../sb.js';
import { toggleLike, toggleBookmark } from '../feed.js';
import { openedPosts, isViewed, onPostPatch } from '../store.js';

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

// ui_post_list_items.dart: AppReportPostListItem / AppDailyPostListItem.
export function PostCard({ post: initial }) {
  const [post, setPost] = useState(initial);
  useEffect(() => onPostPatch((id, patch) => { if (id === String(initial.id)) setPost(p => ({ ...p, ...patch })); }), [initial.id]);
  const daily = post.post_type === 'daily';
  const preview = previewText(post.content);
  const media = daily ? listImageUrls(post) : (post.cover_image_url && !post.cover_image_deleted ? [post.cover_image_url] : []);
  const open = () => { openedPosts.set(post.id, post); go(`/post/${post.id}`); };
  const author = e => { e.stopPropagation(); if (post.author_id) go(`/user/${post.author_id}`); };
  const followUp = post.latest_follow_up && typeof post.latest_follow_up === 'object' ? post.latest_follow_up : null;
  const done = isCompleted(post);
  return (
    <article class="card" onClick={open}>
      <header class={`card-head${daily ? ' daily' : ''}`}>
        <Avatar url={post.author_avatar_url} admin={isAdminRole(post.author_role)} onClick={author} />
        <div class="card-who">
          <span class="card-name" onClick={author}>{post.author_nickname || t('anonymousAuthor')}</span>
          <span class="card-meta">
            {relativeTime(post.created_at)}
            {!daily && <span class={`card-status${done ? ' done' : ''}`}>{done ? t('finished') : t('unfinished')}</span>}
          </span>
        </div>
      </header>
      {!daily && <h2 class="card-title">{post.title || t('noTitle')}</h2>}
      {preview && <p class={`card-text${media.length ? ' with-media' : ''}${daily ? ' daily' : ''}`}>{preview}</p>}
      {followUp && followUp.content && <p class="card-follow">{previewText(followUp.content)}</p>}
      {media.length > 0 && <div class="card-media"><MediaGrid urls={media} /></div>}
      <Metrics post={post} onChange={setPost} />
    </article>
  );
}
