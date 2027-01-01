import { sb } from './sb.js';
import { previewOf } from './pendingUploads.js';

const MEDIA = 'https://media.shesayllc.com/';
const THUMB_BUCKETS = ['image-post', 'image-cover', 'image-comments'];

// Old Supabase storage links point at the same file on the media server. A
// picture picked during this visit shows from the browser itself: it may
// still be uploading.
export function currentUrl(url) {
  const picked = previewOf(url);
  if (picked) return picked;
  const m = /\/storage\/v1\/object\/public\/(.+)$/.exec(url || '');
  return m ? MEDIA + m[1] : url;
}

// Lists load the small copy the app saved next to the picture (thumb_…),
// falling back to the picture itself (image_thumbnails.dart).
export function thumbUrl(url) {
  if (previewOf(url)) return null;
  url = currentUrl(url);
  if (!url.startsWith(MEDIA)) return null;
  const rest = url.slice(MEDIA.length).split('?')[0];
  const slash = rest.indexOf('/');
  if (slash <= 0 || !THUMB_BUCKETS.includes(rest.slice(0, slash))) return null;
  const path = rest.slice(slash + 1);
  const cut = path.lastIndexOf('/');
  const name = path.slice(cut + 1);
  if (name.startsWith('thumb_')) return null;
  return `${MEDIA}${rest.slice(0, slash + 1)}${path.slice(0, cut + 1)}thumb_${name}`;
}

export const isVideoUrl = url => /\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(url || '');

// Pictures still in review or rejected are seen by their uploader only
// (items 68/240): get_media_verdicts lists the ones that have not passed.
const verdicts = new Map();
const mainUrl = url => url.replace(/\/thumb_([^/]*)$/, '/$1');
const waiting = new Set();
export const verdictKnown = url => verdicts.has(mainUrl(url));
export const onVerdicts = fn => { waiting.add(fn); return () => waiting.delete(fn); };
export async function loadVerdicts(urls) {
  const wanted = [...new Set(urls.map(mainUrl))].filter(u => !verdicts.has(u));
  if (!wanted.length) return;
  for (let i = 0; i < wanted.length; i += 200) {
    const part = wanted.slice(i, i + 200);
    const { data, error } = await sb.rpc('get_media_verdicts', { p_urls: part });
    if (error || !Array.isArray(data)) return;
    part.forEach(u => verdicts.set(u, null));
    for (const row of data) verdicts.set(mainUrl(row.url), row);
  }
  waiting.forEach(fn => fn());
}
// 'hidden' | 'marked' (the owner's rejected picture) | 'shown'
export function mediaView(url) {
  const row = verdicts.get(mainUrl(url));
  if (!row) return 'shown';
  if (!row.mine) return 'hidden';
  return row.verdict === 'failed' ? 'marked' : 'shown';
}
