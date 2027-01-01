import { isVideoUrl, savedImageBlock } from './editorTools.js';
import { coverName } from './format.js';
import { isLost, withoutLost } from './pendingUploads.js';

// image_layout.dart: pictures inserted together are one block in the editor,
// `<!--gallery:style=swipe|url|url-->` (no style= : one under another), and
// are saved as readers' apps expect them (savedImageBlock). Videos, quote
// cards and plugins are blocks too. A block always has a line of its own.
const GALLERY_MAX = 50;
const SAVED_BLOCK = /<!--images:(\w+)-->\s*((?:(?:!\[[^\]]*\]\([^)\s]+\)|<!--video:[^>\s]+-->)\s*)+)<!--\/images-->/g;
const PLAIN_RUN = /!\[\]\([^\s)|>]+\)(?:\n!\[\]\([^\s)|>]+\)){0,49}/g;
const HIDDEN = /<!--next-->\n?|\n?<!--covers:[^>]*-->/g;
const MEDIA = /!\[[^\]]*\]\(([^)\s]+)\)|<!--video:([^>\s]+)-->/g;
const mediaIn = text => [...text.matchAll(MEDIA)].map(m => m[1] || m[2]);

export const galleryToken = (urls, layout = 'vertical') => `<!--gallery:${layout === 'vertical' ? '' : `style=${layout}|`}${urls.join('|')}-->`;
export function readGallery(inner) {
  const parts = inner.split('|');
  const style = /^style=(\w+)$/.exec(parts[0])?.[1];
  return { layout: style || 'vertical', urls: (style ? parts.slice(1) : parts).filter(Boolean) };
}
export const mediaTokens = (urls, layout) => {
  const out = [];
  for (let i = 0; i < urls.length; i += GALLERY_MAX) out.push(galleryToken(urls.slice(i, i + GALLERY_MAX), layout));
  return out;
};

// plugin_block.dart: a plugin in a text, its texts one per line inside.
const WORD = /^[A-Za-z0-9_#.-]{0,40}$/;
const plainOptions = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
  .filter(([k, v]) => WORD.test(k) && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && WORD.test(v)))));
export const PLUGIN_RE = /<!--plugin:(\{[^>]*\})-->[^\S\n]*\n?([\s\S]*?)\n?<!--\/plugin-->/g;
export const PLUGIN_MAX = 5;
export function readPlugin(head, inner) {
  try {
    const d = JSON.parse(head);
    const texts = d.t === 0 ? [] : inner.split('\n').map(line => line.trim());
    if (texts.length !== d.t || typeof d.p !== 'string' || typeof d.b !== 'string') return null;
    return { plugin: d.p, version: d.v, id: d.b, texts, options: plainOptions(d.o), choices: d.n || 0, max: d.m || 1, complete: d.i == null };
  } catch (_) { return null; }
}
export function pluginToken(b) {
  const options = plainOptions(b.options);
  const head = { p: b.plugin, v: b.version, b: b.id, ...(b.choices > 0 ? { n: b.choices, m: b.max } : {}), t: b.texts.length, ...(Object.keys(options).length ? { o: options } : {}), ...(b.complete ? {} : { i: 1 }) };
  const line = text => String(text).replace(/<!--|-->/g, '').replace(/\s+/g, ' ').trim();
  return `<!--plugin:${JSON.stringify(head)}-->\n${b.texts.map(line).join('\n')}\n<!--/plugin-->`;
}
const pluginsIn = text => [...text.matchAll(PLUGIN_RE)].map(m => readPlugin(m[1], m[2]));
export const pluginCount = text => pluginsIn(text).length;
export const pluginUnfinished = text => pluginsIn(text).some(p => p?.complete === false);

// Every block of an editor text, in order.
const BLOCK = new RegExp(`<!--gallery:([^>]*)-->|<!--video:([^>\\s]+)-->|<!--postquote:([^>]*)-->|!\\[[^\\]\\n]*\\]\\((https:[^)\\s]+)\\)|${PLUGIN_RE.source}`, 'g');
export const blocksIn = text => [...text.matchAll(BLOCK)].map(m => ({
  from: m.index, to: m.index + m[0].length, token: m[0],
  kind: m[1] !== undefined ? 'gallery' : m[2] ? 'video' : m[3] !== undefined ? 'quote' : m[4] ? 'image' : 'plugin',
}));
// The pictures and videos of a block, and what a gallery looks like.
export const blockMedia = b => (b.kind === 'gallery' ? readGallery(b.token.slice(12, -3)) : { layout: null, urls: b.kind === 'video' ? [b.token.slice(10, -3)] : b.kind === 'image' ? mediaIn(b.token) : [] });
// Where a line break is missing around a block; the last one is followed by
// a line to go on writing.
export const missingBreaks = (text, blocks = blocksIn(text)) => blocks.flatMap((b, i) => [
  ...(b.from > 0 && text[b.from - 1] !== '\n' && blocks[i - 1]?.to !== b.from ? [b.from] : []),
  ...(text[b.to] !== '\n' ? [b.to] : []),
]);
const ownLines = text => {
  let out = '', at = 0;
  for (const p of missingBreaks(text)) { out += `${text.slice(at, p)}\n`; at = p; }
  return out + text.slice(at);
};

// A saved text for the editor, and back.
export const editorBody = saved => ownLines(withoutLost(String(saved || '').replace(/\r\n?/g, '\n'))
  .replace(SAVED_BLOCK, (m, layout, inner) => galleryToken(mediaIn(inner), layout))
  .replace(HIDDEN, '')
  .replace(PLAIN_RUN, run => galleryToken(mediaIn(run))));
export const savedBody = text => text
  .replace(/(<!--gallery:(?!style=)[^>]*-->)\n(?=<!--gallery:(?!style=))/g, '$1\n<!--next-->\n')
  .replace(/<!--gallery:([^>]*)-->/g, (m, inner) => { const g = readGallery(inner); return savedImageBlock(g.urls, g.layout); })
  .trim();

// Pictures and videos of an editor text.
export const editorMedia = text => blocksIn(text).flatMap(b => blockMedia(b).urls);
export const editorImages = text => editorMedia(text).filter(url => !isVideoUrl(url));

// Covers picked in the app (withCovers): kept with the text as long as their
// pictures are in it.
export function withCovers(body, covers) {
  const names = new Set(mediaIn(body).map(coverName));
  const kept = covers.filter(name => names.has(name));
  return kept.length ? `${body}\n<!--covers:${kept.join('|')}-->` : body;
}
export { isLost };
