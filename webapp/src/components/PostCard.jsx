import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { postLatestTime, relativeTime, compactCount, listMarkdown, listImages, isCompleted } from '../format.js';
import { Avatar } from './Avatar.jsx';
import { MediaGrid, ratioOf } from './MediaGrid.jsx';
import { ListBody, followUpText } from './ListBody.jsx';
import { Icon } from '../icons.jsx';
import { go } from '../router.js';
import { session, loginUrl } from '../sb.js';
import { toggleLike, toggleBookmark } from '../feed.js';
import { openedPosts, isViewed, onPostPatch, updatedSinceVisit } from '../store.js';
import { credits } from '../ui.js';
import { mediaView, onVerdicts } from '../media.js';
import { previewLineCount } from '../listPreview.js';
import { needsTranslation, translationByDefault, translate } from '../translate.js';

const isAdminRole = role => role === 'admin' || role === 'super_admin';

// PublicationPriceTags: an item's own price.
export const PriceTag = ({ price, white = false }) => (Number(price) > 0 ? <span class={`price-tag${white ? ' white' : ''}`}>{credits(price)}</span> : null);

// `canReact`: false = the like and bookmark buttons do nothing (a post not
// bought yet). `children`: price and source at the right end.
export function Metrics({ post, onChange, canReact = true, children }) {
  const act = (fn, flag, count) => async e => {
    e.stopPropagation();
    if (!canReact) return;
    if (!session()) { location.href = loginUrl(); return; }
    const was = !!post[flag];
    const before = post[count] || 0;
    onChange({ ...post, [flag]: !was, [count]: Math.max(0, before + (was ? -1 : 1)) });
    try { await fn(post); } catch (_) { onChange({ ...post, [flag]: was, [count]: before }); }
  };
  // AppPostMetrics: an active metric is black, its number bold.
  const viewed = !!session() && (post.__is_viewed || isViewed(post));
  return (
    <div class="metrics">
      <span class={`metric${viewed ? ' on' : ''}`}><Icon name={viewed ? 'visibility' : 'visibilityOutlined'} size={19} color={viewed ? '#000' : '#757575'} />{compactCount(post.view_count)}</span>
      <button class={`metric${post.__is_liked ? ' on' : ''}`} onClick={act(toggleLike, '__is_liked', 'like_count')} aria-label="Like">
        <Icon name={post.__is_liked ? 'favorite' : 'favoriteBorder'} size={19} color={post.__is_liked ? '#000' : '#757575'} />{compactCount(post.like_count)}
      </button>
      <button class={`metric${post.__is_tracked ? ' on' : ''}`} onClick={act(toggleBookmark, '__is_tracked', 'track_count')} aria-label="Bookmark">
        <Icon name={post.__is_tracked ? 'bookmark' : 'bookmarkBorder'} size={19} color={post.__is_tracked ? '#000' : '#757575'} />{compactCount(post.track_count)}
      </button>
      {children && <span class="metrics-end">{children}</span>}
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

// The translation a row came with: the author's own first, then the
// server's (`follow` by follow-up id).
function givenTranslation(post) {
  const own = post.__translation, made = post.__server_translation?.locale === lang ? post.__server_translation : null;
  const title = own?.title || made?.title || '', text = listMarkdown(own?.content || made?.content || '');
  return title || text ? { title, text, follow: made?.follow_ups || {} } : null;
}

// Item 188: "Original / Translation" on list rows. The title, the text and
// the newest follow-ups change together; which shows first follows Language
// and Translation, as in the app. `text` is the row's Markdown.
function useRowTranslation(post, text, followUps) {
  const title = String(post.title || '');
  const part = previewPart(text);
  const foreign = needsTranslation(`${title}\n${part}`.replace(/\[[^\]]*\]\([^)]*\)/g, ' '));
  const [original, setOriginal] = useState(!translationByDefault());
  const [made, setMade] = useState(null);
  const tr = givenTranslation(post) || made;
  useEffect(() => {
    if (!foreign || original || tr) return undefined;
    let live = true;
    Promise.all([title ? translate(title) : '', part ? translate(part) : '', ...followUps.map(f => translate(f.text))])
      .then(([tt, tx, ...tf]) => live && setMade({ title: tt, text: tx, follow: Object.fromEntries(followUps.map((f, i) => [f.id, tf[i]])) }))
      .catch(() => live && setOriginal(true));
    return () => { live = false; };
  }, [foreign, original, !tr, post.id]);
  const shows = foreign && !original && !!tr;
  return {
    foreign, shows,
    toggle: e => { e.stopPropagation(); setOriginal(shows); },
    title: shows && tr.title.trim() ? tr.title : title,
    text: shows && tr.text.trim() ? tr.text : text,
    follow: f => (shows && followUpText(tr.follow[f.id] || '')) || f.text,
  };
}

// post_list_row.dart PostListRow: the one row of every post list (home, tags,
// search, profile, bookmarks, forum, report collection).
// `onMenu`: long press (or right click), on the author's own profile.
// `showSource`: false inside a publication.
export function PostCard({ post: initial, pinned = false, onMenu, canReact = true, showSource = true }) {
  const [post, setPost] = useState(initial);
  // The list was read again: the row shows what changed.
  useEffect(() => { setPost(initial); }, ['content', 'title', 'view_count', 'like_count', 'track_count', '__is_liked', '__is_tracked', 'last_follow_up_at', 'last_modified_at', '__server_translation'].map(k => initial[k]));
  useEffect(() => onPostPatch((id, patch) => { if (id === String(initial.id)) setPost(p => ({ ...p, ...patch })); }), [initial.id]);
  // The pictures' review status or shape came in: the row settles.
  const [, settle] = useState(0);
  useEffect(() => onVerdicts(() => settle(n => n + 1)), []);
  const daily = post.post_type === 'daily';
  // A post not bought yet may come without its text.
  const text = useMemo(() => listMarkdown(post.content) || (daily ? String(post.title || '') : ''), [post.content, post.title, daily]);
  const media = listImages(post, url => mediaView(url) === 'hidden');
  const open = () => { openedPosts.set(post.id, post); go(`/post/${post.id}`); };
  const author = e => { e.stopPropagation(); if (post.author_id) go(`/user/${post.author_id}`); };
  const followUps = (Array.isArray(post.recent_follow_ups) ? post.recent_follow_ups : [post.latest_follow_up])
    .filter(f => f && typeof f === 'object').slice(0, 2)
    .map(f => ({ id: String(f.id || ''), text: followUpText(f.content || '') })).filter(f => f.id && f.text);
  const openFollowUp = f => e => { e.stopPropagation(); openedPosts.set(post.id, post); go(`/post/${post.id}?update=${encodeURIComponent(f.id)}`); };
  const done = isCompleted(post);
  const tr = useRowTranslation(post, text, followUps);
  // A swipe or collage has a fixed shape, whatever its pictures are.
  const maxLines = previewLineCount({
    images: !media ? 0 : media.layout === 'vertical' ? Math.min(media.urls.length, 3) : 1,
    ratio: media && (media.layout === 'swipe' ? 1 : media.layout === 'collage' ? 16 / 9 : ratioOf(media.urls[0])),
    hasTitle: !daily,
  });
  const source = showSource && post.__publication?.id ? post.__publication : null;
  const press = useRef(null);
  const hold = onMenu ? {
    onContextMenu: e => { e.preventDefault(); if (press.current) clearTimeout(press.current.timer); press.current = null; onMenu(post); },
    onTouchStart: e => { const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; onMenu(post); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  } : {};
  return (
    <article class={`card${daily ? ' daily' : ''}${onMenu ? ' holdable' : ''}`} onClick={open} {...hold}>
      <header class={`card-head${daily ? ' daily' : ''}`}>
        <Avatar url={post.author_avatar_url} admin={isAdminRole(post.author_role)} onClick={author} />
        <div class="card-who">
          <span class="card-name" onClick={author}>{post.author_nickname || t('anonymousAuthor')}</span>
          <span class="card-meta">
            {relativeTime(postLatestTime(post))}
            {!daily && <span class={`card-status${done ? ' done' : ''}`}>{done ? t('finished') : t('unfinished')}</span>}
            {tr.foreign && <button class="card-translate" onClick={tr.toggle}>{t(tr.shows ? 'showOriginal' : 'showTranslation')}</button>}
            {updatedSinceVisit(post, session()?.user?.id) && <span class="card-updated">{t('updatedSinceLastVisit')}</span>}
          </span>
        </div>
        {pinned && <span class="card-pin"><Icon name="pushPin" size={16} color="#bb69fb" /></span>}
      </header>
      {!daily && <h2 class="card-title">{tr.title || t('noTitle')}</h2>}
      {text && maxLines > 0 && <ListBody text={tr.text} original={text} maxLines={maxLines} gap={daily ? 8 : 5} />}
      {followUps.length > 0 && <div class="card-follows">{followUps.map(f => <p key={f.id} class="card-follow" onClick={openFollowUp(f)}>{tr.follow(f)}</p>)}</div>}
      {media && <div class="card-media"><MediaGrid urls={media.urls} layout={media.layout} onRatio={() => settle(n => n + 1)} /></div>}
      <Metrics post={post} onChange={setPost} canReact={canReact}>
        <PriceTag price={post.price ?? (post.updates_paid === true ? post.updates_price : null)} />
        {source && <a class="card-source" href={`#/publication/${encodeURIComponent(source.id)}${source.publication_type ? `?type=${source.publication_type}` : ''}`} onClick={e => e.stopPropagation()}><Icon name="lensBlur" size={14} color="#bb69fb" /><span>{source.title}</span></a>}
      </Metrics>
    </article>
  );
}
