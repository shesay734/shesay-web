import { t } from '../i18n.js';
import { session } from '../sb.js';
import { compactCount, listImages, listImageUrls, previewText, relativeTime } from '../format.js';
import { currentUrl, loadVerdicts, mediaView, onVerdicts, thumbUrl, verdictKnown } from '../media.js';
import { isViewed, updatedSinceVisit } from '../store.js';
import { useEffect, useState } from 'preact/hooks';
import { Avatar } from './Avatar.jsx';
import { Icon } from '../icons.jsx';
import { PriceTag } from './PostCard.jsx';

const Metric = ({ on, icon, off, count }) => <span class={`mini-metric${on ? ' on' : ''}`}><Icon name={on ? icon : off} size={13} color={on ? '#000' : '#9e9e9e'} />{compactCount(count)}</span>;

// tracking_page.dart BookmarkPostListItem(compact), the row of the
// publication editors: one line of author, counts, time and price; at most
// two lines of text with a square picture as tall as they are. `picked`:
// null outside selection mode.
export function CompactPost({ post, author, picked = null, ...rest }) {
  const [, checked] = useState(0);
  const urls = listImageUrls(post);
  useEffect(() => { const stop = onVerdicts(() => checked(n => n + 1)); loadVerdicts(urls); return stop; }, [post.id, urls.length]);
  const daily = post.post_type === 'daily' || !post.title;
  const cover = listImages({ ...post, post_type: daily ? 'daily' : 'report' }, url => !verdictKnown(url) || mediaView(url) === 'hidden')?.urls[0];
  const text = previewText(post.content);
  const viewed = isViewed(post);
  const mask = ['auto_reviewing', 'manual_reviewing'].includes(post.compliance) ? 'underReview' : post.is_delisted === true ? 'takenOfflineLabel' : null; // l10n: underReview takenOfflineLabel
  return (
    <div class={`compact-post${picked ? ' picked' : ''}`} {...rest}>
      <div class="compact-head">
        <Avatar url={author?.avatar_url} size={18} />
        <b>{author?.nickname || t('author')}</b>
        <span class="compact-info">
          <Metric on={viewed} icon="visibility" off="visibilityOutlined" count={post.view_count} />
          <Metric on={post.__is_liked === true} icon="favorite" off="favoriteBorder" count={post.like_count} />
          <Metric on={post.__is_tracked === true || post.is_tracked === true} icon="bookmark" off="bookmarkBorder" count={post.track_count} />
          {relativeTime(post.created_at)}
          {updatedSinceVisit(post, session()?.user?.id) && <span class="card-updated">{t('updatedSinceLastVisit')}</span>}
        </span>
        <PriceTag price={post.price ?? (post.updates_paid === true ? post.updates_price : null)} />
      </div>
      <div class={`compact-body${picked !== null && !cover ? ' clear' : ''}`}>
        <div class="compact-text">
          {daily ? <p class="two">{text}</p> : <><strong>{post.title}</strong>{text && <p class="one">{text}</p>}</>}
        </div>
        {cover && <img src={thumbUrl(cover) || currentUrl(cover)} alt="" loading="lazy" onError={e => { if (e.currentTarget.src !== currentUrl(cover)) e.currentTarget.src = currentUrl(cover); }} />}
      </div>
      {picked !== null && <span class={`pick round${picked ? ' on' : ''}`} />}
      {mask && <span class={`compact-mask${mask === 'underReview' ? ' review' : ''}`}>{t(mask)}</span>}
    </div>
  );
}
