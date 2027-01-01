import { t } from './i18n.js';
import '../../markdown-rules.js';

// Same wording and cut-offs as the app (services/post_format.dart).
export function relativeTime(raw) {
  const time = Date.parse(raw || '');
  if (Number.isNaN(time)) return '';
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return t('justNow');
  if (minutes < 60) return t('minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t('daysAgo', { count: days });
  if (days < 365) return t('monthsAgo', { count: Math.floor(days / 30) });
  return t('yearsAgo', { count: Math.floor(days / 365) });
}

// When a post last changed for its readers: its publication, newest
// follow-up or newest published modification, whichever is latest.
export function postLatestTime(post) {
  return [post.published_at || post.created_at, post.last_follow_up_at, post.last_modified_at]
    .filter(raw => !Number.isNaN(Date.parse(raw || '')))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

export function compactCount(value) {
  const n = parseInt(value, 10) || 0;
  if (n < 1000) return String(n);
  if (n < 1000000) return `${Math.floor(n / 1000)}k`;
  return `${Math.floor(n / 1000000)}M`;
}

export function dateTime(raw) {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// What lists leave out of a text (ui_common.dart _previewPartSource):
// pictures, quoted posts, other markers, post links, bare picture links.
const LEFT_OUT = new RegExp(`\\s*(?:(?:${[
  String.raw`[!！]\s*\[[^\]]*\]\s*\((?:[^()]|\([^()]*\))*\)`,
  String.raw`<?!--\s*postquote:[^]*?(?:-->|$)`,
  String.raw`<!--[^>]*-->`,
  // A marker cut in two at the end of a paid preview.
  String.raw`<!--(?:plugin|/|images|video|next|covers)[^>]*$`,
  String.raw`shesay://post/[A-Za-z0-9_-]+`,
  String.raw`(?<![(\w])https?://[^\s)]+\.(?:[jJ][pP][eE]?[gG]|[pP][nN][gG]|[wW][eE][bB][pP]|[gG][iI][fF])\b`,
].join('|')})\\s*)+`, 'g');
// listPreviewMarkdown: what is taken out never leaves an empty line of its
// own, only as many line breaks as were written on one side of it.
export const listMarkdown = text => String(text || '').replace(/\r\n?/g, '\n').trim().replace(LEFT_OUT, whole => {
  if (!whole.includes('\n')) return whole.trim().length < whole.length ? ' ' : '';
  const before = /^\s*/.exec(whole)[0], after = /\s*$/.exec(whole)[0];
  const breaks = Math.max(1, before.split('\n').length - 1, after.split('\n').length - 1);
  return '\n'.repeat(Math.min(breaks, 2)) + after.slice(after.lastIndexOf('\n') + 1);
}).trim();

// The same on plain lines, the marks drawn as plain text (small previews).
export function previewText(content) {
  return listMarkdown(content)
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/gm, '$1')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}%{2,}\s*|%{2,}\s*$/gm, '')
    .replace(/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$\n?/gm, '')
    .replace(/^(\s*)[-*+][ \t]+(?=\S)/gm, '$1• ')
    .replace(/^.+$/gm, line => SheSayMarkdown.plain(line))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// post_covers.dart: up to three pictures picked in the app as the post's
// cover, kept by file name at the end of the body.
export const coverName = url => url.split(/[?#]/)[0].split('/').pop().replace(/\.\w+$/, '');
export const coversOf = body => (/<!--covers:([^>]*)-->/.exec(body || '')?.[1] || '').split('|').filter(Boolean);
export function coverUrlsOf(body) {
  const names = coversOf(body);
  if (!names.length) return names;
  const urls = new Map([...body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map(m => [coverName(m[1]), m[1]]));
  return names.map(name => urls.get(name)).filter(Boolean);
}

// image_layout.dart savedImageBlocks: the picture blocks of a text in order,
// each with its layout (videos left out).
const ITEM = String.raw`(?:!\[[^\]]*\]\([^)\s]+\)|<!--video:[^>\s]+-->)`;
const IMAGE_BLOCK = new RegExp(`<!--images:(swipe|collage)-->\\s*(?:${ITEM}\\s*)+<!--/images-->|${ITEM}(?:\\n${ITEM})*|https?://[^\\s)]+\\.(?:jpg|jpeg|png|webp|gif)`, 'gi');
const imageBlocks = body => [...body.matchAll(IMAGE_BLOCK)].map(m => ({
  layout: m[1] || 'vertical',
  urls: (m[0].startsWith('http') ? [m[0]] : [...m[0].matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map(x => x[1]))
    .filter(url => /^https:\/\//i.test(url) && !/\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(url)),
}));

// post_list_row.dart: a report's cover; else the covers the author picked, as
// a collage, or a daily post's first picture block this reader may see.
export function listImages(post, hidden) {
  const content = withMedia(post);
  if (post.post_type !== 'daily' && post.cover_image_url && !post.cover_image_deleted) return { layout: 'vertical', urls: [post.cover_image_url] };
  for (const block of [{ layout: 'collage', urls: coverUrlsOf(content) }, ...(post.post_type === 'daily' ? imageBlocks(content) : [])]) {
    const urls = block.urls.filter(url => !hidden(url));
    if (urls.length) return { layout: block.layout, urls };
  }
  return null;
}

// A list may carry only the start of a text; the pictures after it come apart.
function withMedia(post) {
  const content = String(post.content || '');
  return post.__cut_media ? `${content}\n\n${post.__cut_media}` : content;
}

// Every picture a list row may show (their review status is asked together).
export const listImageUrls = post => [...new Set([
  ...(post.cover_image_url && !post.cover_image_deleted ? [post.cover_image_url] : []),
  ...imageBlocks(withMedia(post)).flatMap(b => b.urls),
])];

export const isCompleted = post => !!post.completed_at;
