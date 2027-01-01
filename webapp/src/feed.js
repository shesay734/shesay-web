import { sb, session } from './sb.js';
import { lang } from './i18n.js';
import { readList } from './translate.js';

// The Flow tab's feed, as in the app (feed_grid_view.dart +
// feed_recommendations.dart): recommended posts first (get_unseen_feed_bundle,
// leaving out what this reader has already seen), then "All"
// (get_visible_feed_bundle), whose first page comes with the last
// recommendation page.
const PAGE = 12;
const read = key => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) { return []; } };
const write = (key, list) => { try { localStorage.setItem(key, JSON.stringify(list.slice(-2000))); } catch (_) {} };

export function createFeed({ filters = {}, search = null, tag = null } = {}) {
  const uid = session()?.user?.id || null;
  const key = uid ? `feed_pending_${uid}` : 'feed_seen_guest';
  const seen = new Set();
  const candidates = new Set();
  const seed = String(Date.now());
  // Recommendations are for members (get_unseen_feed_bundle needs an
  // account); visitors who are not signed in get "All" straight away.
  const recommends = !!uid && !search && !tag;
  let recommendedMore = recommends;
  let allOffset = 0, allMore = true, prefetchedAll = null;
  const completed = filters.completed ? true : filters.unfinished ? false : null;

  async function upload() {
    if (!uid) return;
    const batch = read(key).slice(0, 100);
    if (!batch.length) return;
    const { error } = await sb.rpc('record_feed_impressions', { p_post_ids: batch });
    if (error) return;
    write(key, read(key).filter(id => !batch.includes(id)));
  }

  function shape(rows, ids) {
    const byId = new Map();
    for (const row of rows || []) if (row && row.id) byId.set(String(row.id), row);
    return ids.map(id => byId.get(String(id))).filter(Boolean).map(p => {
      const a = p.__author || {};
      return { ...p, author_avatar_url: a.avatar_url || null, author_nickname: a.nickname || null, author_role: a.role || null };
    });
  }

  return {
    get inAll() { return !recommendedMore; },
    recommends,
    markVisible(id) {
      if (seen.has(id)) return;
      seen.add(id);
      const list = read(key);
      if (!list.includes(id)) { list.push(id); write(key, list); }
      if (uid) upload();
    },
    // { posts, done, all } — `all` marks posts of the "All" section.
    async next() {
      if (recommendedMore) {
        await upload();
        const { data, error } = await readList('get_unseen_feed_bundle', {
          p_limit: PAGE,
          p_excluded_ids: [...new Set([...candidates, ...read(key), ...seen])],
          p_seed: seed,
          p_completed: completed,
          p_recent_week: !!filters.recentWeek,
          p_search: search,
          p_locale: lang,
          p_all_post_types: ['report', 'daily'],
        });
        if (error) throw error;
        const ids = (data.items || []).map(r => r.content_id).filter(id => !seen.has(id));
        ids.forEach(id => candidates.add(id));
        recommendedMore = data.has_more === true;
        prefetchedAll = data.all_page || null;
        const posts = shape(data.posts, ids);
        if (posts.length || recommendedMore) return { posts, all: false, done: false };
      }
      if (!allMore) return { posts: [], all: true, done: true };
      let page = allOffset === 0 ? prefetchedAll : null;
      prefetchedAll = null;
      if (!page) {
        // A tag's page: the posts that use it, newest first.
        const { data, error } = await (tag ? readList('get_tag_feed_bundle', {
          p_tag: tag, p_offset: allOffset, p_limit: PAGE, p_locale: lang,
        }) : readList('get_visible_feed_bundle', {
          p_offset: allOffset, p_limit: PAGE, p_post_types: ['report', 'daily'], p_author_ids: null,
          p_completed_only: !!filters.completed, p_unfinished_only: !!filters.unfinished,
          p_recent_week: !!filters.recentWeek, p_search: search, p_locale: lang,
        }));
        if (error) throw error;
        page = data;
      }
      const ids = (page.ids || []).map(String);
      allOffset += ids.length;
      allMore = page.has_more === true && ids.length > 0;
      return { posts: shape(page.posts, ids), all: true, done: !allMore };
    },
  };
}

export async function toggleLike(post) {
  const uid = session()?.user?.id;
  if (!uid) return false;
  if (post.__is_liked) {
    const { error } = await sb.from('likes').delete().eq('user_id', uid).eq('post_id', post.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('likes').insert({ user_id: uid, post_id: post.id });
    if (error && error.code !== '23505') throw error;
  }
  return true;
}

export async function toggleBookmark(post) {
  const uid = session()?.user?.id;
  if (!uid) return false;
  const tracks = sb.from('tracks');
  const { error } = post.__is_tracked
    ? await tracks.delete().eq('user_id', uid).eq('post_id', post.id)
    : await tracks.upsert({ user_id: uid, post_id: post.id }, { onConflict: 'user_id,post_id', ignoreDuplicates: true });
  if (error) throw error;
  return true;
}
