import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { PostCard } from '../components/PostCard.jsx';
import { currentUrl } from '../media.js';

// publication_removal_list_page.dart: what was just removed from a
// publication (a "removed from publication" notice; kept 10 days). Posts open
// their page; images and novel chapters do not open.
export default function RemovalList({ listId }) {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    sb.rpc('get_publication_removal_list', { p_list_id: listId }).then(({ data, error }) => {
      if (error || !data || typeof data !== 'object') setFailed(true); else setList(data);
    });
  }, [listId]);
  if (failed) return <p class="empty">{t('notificationContentUnavailable')}</p>;
  if (!list) return <div class="page-loading"><span class="spinner" /></div>;
  const items = Array.isArray(list.items) ? list.items : [];
  const posts = items.filter(i => i.kind === 'post');
  const chapters = items.filter(i => i.kind === 'novel');
  const images = items.filter(i => i.kind === 'image');
  return (
    <div>
      <h1 class="page-title">{list.publication_title || t('publication')}</h1>
      {!posts.length && !chapters.length && !images.length && <p class="empty">{t('noContent')}</p>}
      {posts.map((post, i) => (
        <div key={post.id} class={`feed-row${i === posts.length - 1 ? ' last' : ''}`}>
          <PostCard post={{ ...post, author_nickname: post.__author?.nickname, author_avatar_url: post.__author?.avatar_url, author_role: post.__author?.role, __is_liked: post.__is_liked === true, __is_tracked: post.__is_tracked === true }} />
        </div>
      ))}
      {chapters.map(c => <div key={c.id} class="removal-chapter"><span>{c.chapter_num ?? ''}</span><span>{c.title || ''}</span></div>)}
      {images.length > 0 && <div class="removal-images">{images.map(img => <img key={img.id} src={currentUrl(img.public_url || '')} alt="" loading="lazy" />)}</div>}
    </div>
  );
}
