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

// List previews: no pictures, layout marks or post links (ui_common.dart
// listPreviewMarkdown), and the inline Markdown marks drawn as plain text.
const MD_IMAGE = /[!！]\s*\[[^\]]*\]\s*\((?:[^()]|\([^()]*\))*\)/gs;
const POST_QUOTE = /<?!--\s*postquote:.*?(?:-->|$)/gs;
const HTML_COMMENT = /<!--[^>]*-->/g;
const POST_LINK = /shesay:\/\/post\/[A-Za-z0-9_-]+/g;
const BARE_IMAGE = /(?<![(\w])https?:\/\/[^\s)]+\.(?:jpg|jpeg|png|webp|gif)\b/gi;
export function previewText(content) {
  return String(content || '')
    .replace(/\r\n?/g, '\n')
    .replace(MD_IMAGE, '').replace(POST_QUOTE, '').replace(HTML_COMMENT, '')
    .replace(POST_LINK, '').replace(BARE_IMAGE, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/gm, '$1')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}%{2,}\s*|%{2,}\s*$/gm, '')
    .replace(/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$\n?/gm, '')
    .replace(/^(\s*)[-*+][ \t]+(?=\S)/gm, '$1• ')
    .replace(/^.+$/gm, line => SheSayMarkdown.plain(line))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The cover, then the pictures in the body (feed_grid_view.dart _listImageUrls).
export function listImageUrls(post) {
  const urls = [];
  const add = url => { url = (url || '').trim(); if (url && !urls.includes(url)) urls.push(url); };
  if (post.cover_image_url && !post.cover_image_deleted) add(post.cover_image_url);
  const content = String(post.content || '');
  for (const m of content.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) add(m[1]);
  for (const m of content.matchAll(/https?:\/\/[^\s)]+\.(?:jpg|jpeg|png|webp|gif)/gi)) add(m[0]);
  return urls.filter(u => /^https:\/\//i.test(u));
}

export const isCompleted = post => !!post.completed_at;
