import { sb } from './sb.js';

// post_hashtags.dart: `#text` (or `＃text`) is a tag, by the same rule as the
// database's private.post_hashtags. activeHashtagQuery gives the tag being
// typed at the caret (its # position and the text after it), or null.
const TAG_CHAR = /^[\p{L}\p{N}\p{M}_-]$/u;
const BLOCKED_BEFORE = /^[A-Za-z0-9_#＃&/\\]$/;
export function activeHashtagQuery(text, caret) {
  if (caret < 1 || caret > text.length) return null;
  const chars = [...text.slice(0, caret)];
  let i = chars.length;
  while (i > 0 && TAG_CHAR.test(chars[i - 1])) i--;
  if (i < 1) return null;
  const hash = chars[i - 1];
  if (hash !== '#' && hash !== '＃') return null;
  if (i >= 2 && BLOCKED_BEFORE.test(chars[i - 2])) return null;
  const query = chars.slice(i).join('');
  if (query.startsWith('-')) return null;
  return { start: chars.slice(0, i - 1).join('').length, query };
}

// HashtagSuggestions: existing tags of listed posts containing the typed
// text, most used first (get_post_tag_suggestions), kept 3 minutes; empty
// answers are not kept, so new tags show at once.
const cache = new Map();
export async function tagSuggestions(query) {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 180000) return hit.items;
  const { data, error } = await sb.rpc('get_post_tag_suggestions', { p_query: key, p_limit: 10 });
  if (error) return [];
  const items = (data || []).filter(r => r && r.tag).map(r => ({ tag: String(r.tag), count: Number(r.use_count) || 0 }));
  if (items.length) cache.set(key, { at: Date.now(), items });
  return items;
}
export const clearTagCache = () => cache.clear();

// image_layout.dart: several pictures inserted together are shown one under
// another (vertical), as a horizontal swipe or as a collage. Saved, a block is
// plain image Markdown wrapped in <!--images:swipe|collage--> … <!--/images-->
// (vertical is not wrapped); a video is its <!--video:URL--> token.
export const isVideoUrl = url => /\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(url);
export function savedImageBlock(urls, layout) {
  const lines = urls.map(u => (isVideoUrl(u) ? `<!--video:${u}-->` : `![](${u})`)).join('\n');
  return layout === 'vertical' ? lines : `<!--images:${layout}-->\n${lines}\n<!--/images-->`;
}
export const mediaMarkdown = url => savedImageBlock([url], 'vertical');

// insertPostQuote: an in-app article link (https://shesayllc.com/post.html?id=…)
// becomes a quote card token with the post's id, title and cover.
export const POST_LINK_PREFIX = 'https://shesayllc.com/post.html?id=';
export function readPostQuote(encoded) {
  try {
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) || {};
  } catch (_) { return {}; }
}
export function postQuoteToken(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return `<!--postquote:${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_')}-->`;
}

// post_hashtags.dart hashtagsIn / originalHashtag: the tags of a text in
// reading order, and the author's own tag behind one a translation changed
// (#地震 → #earthquake): the one at the same place in the original.
export const HASHTAG_RE = /(?<![A-Za-z0-9_#＃&/\\])[#＃]([\p{L}\p{N}\p{M}_]+(?:-[\p{L}\p{N}\p{M}_]+)*)/gu;
export const hashtagsIn = text => [...String(text || '').matchAll(HASHTAG_RE)].map(m => m[1]).filter(tag => !/^[0-9_-]+$/.test(tag));
export function originalHashtag(tapped, shown, original) {
  const originals = hashtagsIn(original);
  const same = originals.find(tag => tag.toLowerCase() === tapped.toLowerCase());
  if (same) return same;
  const shownTags = hashtagsIn(shown);
  const index = shownTags.indexOf(tapped);
  return index >= 0 && shownTags.length === originals.length ? originals[index] : tapped;
}
