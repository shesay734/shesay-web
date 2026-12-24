// The post body renderer of the website's post page (post.html), which
// follows the app's Markdown rules: blank lines kept, galleries (item 269),
// footnotes, highlights, callouts, custom panels, Cloud links.
import { marked } from 'marked';
import DOMPurify from 'dompurify';

const escapeHtml = value => { const node = document.createElement('div'); node.textContent = value ?? ''; return node.innerHTML; };
const isVideoUrl = url => /\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(url);
const mediaNode = (url, { controls = false, fit = 'cover' } = {}) => {
  const node = document.createElement(isVideoUrl(url) ? 'video' : 'img');
  node.setAttribute('src', url);
  node.className = 'gallery-media';
  node.style.objectFit = fit;
  // Not visible to visitors (in review / failed): left out.
  node.addEventListener('error', () => node.closest('.gallery-tile, .gallery-swipe-page')?.remove());
  if (node.tagName === 'VIDEO') {
    node.setAttribute('playsinline', '');
    node.setAttribute('preload', 'metadata');
    if (controls) node.setAttribute('controls', '');
    else {
      // A tile shows the video's first frame (mobile browsers show
      // nothing for preload alone).
      node.muted = true;
      node.setAttribute('src', `${url}#t=0.1`);
    }
  } else {
    node.loading = 'lazy';
    node.alt = '';
  }
  return node;
};
const tile = (url, onTap, more = 0) => {
  const cell = document.createElement('div');
  cell.className = 'gallery-tile';
  cell.dataset.url = url;
  cell.appendChild(mediaNode(url));
  if (isVideoUrl(url)) {
    const mark = document.createElement('span');
    mark.className = 'gallery-play';
    cell.appendChild(mark);
  }
  if (more > 0) {
    const plus = document.createElement('span');
    plus.className = 'gallery-more';
    plus.textContent = `+${more}`;
    cell.appendChild(plus);
  }
  cell.addEventListener('click', onTap);
  return cell;
};
function openGalleryViewer(urls, start) {
  const viewer = document.createElement('div');
  viewer.className = 'gallery-viewer';
  const track = document.createElement('div');
  track.className = 'gallery-viewer-track';
  urls.forEach(url => {
    const page = document.createElement('div');
    page.className = 'gallery-viewer-page';
    page.appendChild(mediaNode(url, { controls: true, fit: 'contain' }));
    track.appendChild(page);
  });
  const close = document.createElement('button');
  close.className = 'gallery-viewer-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '✕';
  close.addEventListener('click', () => viewer.remove());
  viewer.append(track, close);
  document.body.appendChild(viewer);
  track.scrollLeft = track.clientWidth * start;
}
function layoutGallery(root) {
  const urls = JSON.parse(root.dataset.urls || '[]');
  root.replaceChildren();
  if (!urls.length) { root.remove(); return; }
  if (root.dataset.layout === 'collage') {
    const shown = urls.slice(0, 3);
    const open = i => () => openGalleryViewer(urls, i);
    const grid = document.createElement('div');
    grid.className = `gallery-collage n${shown.length}`;
    shown.forEach((url, i) => grid.appendChild(
      tile(url, open(i), i === shown.length - 1 ? urls.length - shown.length : 0)));
    // One picture keeps its shape, cropped to the golden ratio at most
    // (item 219); one video is 16:9.
    const only = grid.children.length === 1 && grid.querySelector('img');
    if (only) only.addEventListener('load', () => {
      const ratio = Math.min(Math.max(only.naturalWidth / Math.max(only.naturalHeight, 1), 0.618), 1 / 0.618);
      grid.style.setProperty('--ratio', String(ratio));
    });
    root.appendChild(grid);
    return;
  }
  const track = document.createElement('div');
  track.className = 'gallery-swipe';
  urls.forEach(url => {
    const page = document.createElement('div');
    page.className = 'gallery-swipe-page';
    const media = mediaNode(url, { controls: true, fit: 'contain' });
    if (media.tagName === 'IMG') media.addEventListener('click', () => openGalleryViewer(urls, urls.indexOf(url)));
    page.appendChild(media);
    track.appendChild(page);
  });
  const position = document.createElement('div');
  position.className = 'gallery-position';
  const show = page => {
    if (urls.length > 9) { position.textContent = `${page + 1}/${urls.length}`; return; }
    position.replaceChildren(...urls.map((_, i) => {
      const dot = document.createElement('span');
      dot.className = i === page ? 'on' : '';
      return dot;
    }));
  };
  track.addEventListener('scroll', () => show(Math.round(track.scrollLeft / Math.max(track.clientWidth, 1))));
  show(0);
  root.append(track, position);
}
const galleryElement = ({ layout, urls }) => {
  const root = document.createElement('div');
  root.className = 'gallery';
  root.dataset.layout = layout;
  root.dataset.urls = JSON.stringify(urls);
  return root;
};
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const superscriptNumber = n => String(n).split('').map(d => SUPERSCRIPTS[Number(d)]).join('');
const renderFootnotes = source => {
  if (!source.includes('[^')) return source;
  const fenceRe = /^\s{0,3}(```|~~~)/;
  const defRe = /^\s{0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
  const refRe = /`[^`\n]*`|\[\^([^\]\s]+)\]/g;
  const defs = new Map();
  const body = [];
  let inFence = false, open = null;
  for (const line of source.split('\n')) {
    if (fenceRe.test(line)) inFence = !inFence;
    const def = inFence ? null : defRe.exec(line);
    if (def) { open = def[1]; defs.set(open, [def[2]]); continue; }
    if (open !== null && /^( {2,}|\t)\S/.test(line)) { defs.get(open).push(line.trim()); continue; }
    open = null;
    body.push(line);
  }
  const numbers = new Map();
  inFence = false;
  for (let i = 0; i < body.length; i++) {
    if (fenceRe.test(body[i])) inFence = !inFence;
    if (inFence) continue;
    body[i] = body[i].replace(refRe, (full, id) => {
      if (!id) return full;
      if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
      return superscriptNumber(numbers.get(id));
    });
  }
  if (!defs.size) return body.join('\n');
  for (const id of defs.keys()) if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
  const ordered = [...defs.keys()].sort((a, b) => numbers.get(a) - numbers.get(b));
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  const tail = [];
  for (const id of ordered) tail.push(`${superscriptNumber(numbers.get(id))} ${defs.get(id).join(' ').trim()}`, '');
  return [...body, '', '---', ...tail].join('\n').trimEnd();
};
const HIGHLIGHT_CLASSES = {
  '🔴': 'md-mark-red', '🟠': 'md-mark-orange', '🟢': 'md-mark-green',
  '🔵': 'md-mark-blue', '🟣': 'md-mark-purple', '🟤': 'md-mark-brown',
  '⚪': 'md-mark-white', '⚫': 'md-mark-black',
};
const CALLOUT_GROUPS = {
  tip: 'tip', success: 'tip', check: 'tip', done: 'tip',
  important: 'important', example: 'important',
  warning: 'warning', question: 'warning', help: 'warning',
  caution: 'caution', danger: 'caution', error: 'caution', bug: 'caution',
};
const tagHref = tag => `#/tag/${encodeURIComponent(tag)}`;
const enhanceInlineTextNodes = root => {
  const highlightRe = /==(?:(🔴|🟠|🟡|🟢|🔵|🟣|🟤|⚪|⚫)[ \t]*)?(?=[^\s=])(.+?)(?<=[^\s=])==/gu;
  const hashtagRe = /(?<![A-Za-z0-9_#＃&/\\])[#＃]([\p{L}\p{N}\p{M}_]+(?:-[\p{L}\p{N}\p{M}_]+)*)/gu;
  const allDigitsRe = /^[0-9_\-]+$/;
  const applyPattern = (regex, buildNode, shouldSkipMatch) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p || p.closest('code,pre,a,script,style,mark')) continue;
      nodes.push(n);
    }
    for (const node of nodes) {
      const text = node.data;
      regex.lastIndex = 0;
      let last = 0, changed = false;
      const frag = document.createDocumentFragment();
      for (const m of text.matchAll(regex)) {
        if (shouldSkipMatch && shouldSkipMatch(m)) continue;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        frag.appendChild(buildNode(m));
        last = m.index + m[0].length;
        changed = true;
      }
      if (!changed) continue;
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.replaceWith(frag);
    }
  };
  applyPattern(highlightRe, m => {
    const mark = document.createElement('mark');
    mark.className = HIGHLIGHT_CLASSES[m[1]] ? `md-mark ${HIGHLIGHT_CLASSES[m[1]]}` : 'md-mark';
    mark.textContent = m[2];
    return mark;
  });
  applyPattern(hashtagRe, m => {
    // Opens the posts that use the tag (pages/TagPosts.jsx).
    const link = document.createElement('a');
    link.className = 'md-hashtag';
    link.setAttribute('href', tagHref(m[1]));
    link.textContent = m[0];
    return link;
  }, m => allDigitsRe.test(m[1]));
};
const enhanceCallouts = root => {
  const headerRe = /^\s*\[!([A-Za-z]+)\][+-]?[ \t]*(.*)$/;
  root.querySelectorAll('blockquote').forEach(bq => {
    const firstP = bq.firstElementChild;
    if (!firstP || firstP.tagName !== 'P') return;
    const firstNode = firstP.firstChild;
    if (!firstNode || firstNode.nodeType !== Node.TEXT_NODE) return;
    const m = headerRe.exec(firstNode.data);
    if (!m) return;
    const type = m[1].toLowerCase();
    const group = CALLOUT_GROUPS[type] || 'note';
    const titleText = m[2].trim() || (type[0].toUpperCase() + type.slice(1));
    const callout = document.createElement('div');
    callout.className = group === 'note' ? 'md-callout' : `md-callout md-callout-${group}`;
    const title = document.createElement('div');
    title.className = 'md-callout-title';
    title.textContent = titleText;
    callout.appendChild(title);
    const next = firstNode.nextSibling;
    firstNode.remove();
    if (next && next.nodeName === 'BR') next.remove();
    if (!firstP.childNodes.length || (firstP.childNodes.length === 1 && firstP.firstChild.nodeType === Node.TEXT_NODE && firstP.firstChild.data === '')) {
      firstP.remove();
    }
    while (bq.firstChild) callout.appendChild(bq.firstChild);
    bq.replaceWith(callout);
  });
};
const renderMarkdownChunk = (chunk, depth = 0) => {
  const customs = [];
  const rawLines = chunk
    .replace(/<!--video:(https:\/\/[^>\s]+)-->/g, '![]($1)')
    .replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const fenceRe = /^\s{0,3}(```|~~~)/;
  const lines = [];
  let inFence = false;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (fenceRe.test(line)) { inFence = !inFence; lines.push(line); continue; }
    if (!inFence && depth < 4 && /^\s*%{2,}/.test(line)) {
      const trimmed = line.trim();
      const marker = /^%{2,}/.exec(trimmed)[0];
      const rest = trimmed.slice(marker.length);
      const inlineEnd = /%{2,}\s*$/.exec(rest);
      const pushCustom = (bodyText, endIdx) => {
        customs.push(bodyText);
        if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
        lines.push(`SHESAYCUSTOM${customs.length - 1}`);
        if (endIdx + 1 < rawLines.length && rawLines[endIdx + 1].trim() !== '') lines.push('');
      };
      if (inlineEnd && inlineEnd.index > 0) {
        pushCustom(rest.slice(0, inlineEnd.index).trim(), i);
        continue;
      }
      const blockBody = rest.trim() ? [rest] : [];
      let closedAt = -1;
      for (let j = i + 1; j < rawLines.length; j++) {
        const endMatch = /%{2,}$/.exec(rawLines[j].trimEnd());
        if (endMatch) {
          const before = rawLines[j].trimEnd().slice(0, endMatch.index);
          if (before.trim()) blockBody.push(before);
          closedAt = j;
          break;
        }
        blockBody.push(rawLines[j]);
      }
      if (closedAt >= 0) {
        pushCustom(blockBody.join('\n'), closedAt);
        i = closedAt;
        continue;
      }
    }
    lines.push(line);
  }
  const listItem = /^\s{0,3}([-*+]|\d{1,9}[.)])\s/;
  const out = [];
  let fence = false, blanks = 0, afterList = false;
  for (const line of lines) {
    const isFence = fenceRe.test(line);
    if (!fence && line.trim() === '') { blanks++; continue; }
    if (blanks > 0) {
      if (out.length) {
        // Exact match to preserveBlankLines in the app (blockSpacing: 0):
        // each blank line becomes one visible empty line between real
        // paragraph breaks, except synthetic breaks next to SHESAYCUSTOM.
        const prevIsCustom = /^SHESAYCUSTOM\d+$/.test(out[out.length - 1].trim());
        const curIsCustom = /^SHESAYCUSTOM\d+$/.test(line.trim());
        const emit = (prevIsCustom || curIsCustom) ? Math.max(0, blanks - 1) : blanks;
        out.push('');
        if (emit > 0) {
          for (let n = 0; n < emit; n++) out.push('\u00a0');
          out.push('');
        }
      }
      blanks = 0; afterList = false;
    }
    if (!fence) {
      // Text is never turned into a heading by a line under it: `---`
      // is a rule, `===` / `-` / `--` stay plain text (as in the app).
      const above = out.length && out[out.length - 1].trim() !== '';
      if (!afterList && above && /^ {0,3}(=+|-{1,2})[ \t]*$/.test(line)) {
        const at = line.search(/[=-]/);
        out.push(`${line.slice(0, at)}\\${line.slice(at)}`);
        continue;
      }
      if (afterList && !listItem.test(line) && !/^\s/.test(line)) out.push('');
      afterList = listItem.test(line) || (afterList && /^\s/.test(line));
      if (/^ {0,3}-{3,}[ \t]*$/.test(line) && out.length && out[out.length - 1].trim() !== '') out.push('');
    }
    if (isFence) fence = !fence;
    out.push(line);
  }
  const kept = out.join('\n');
  const rawHtml = true
    ? marked.parse(kept.replace(/^( {0,3}>.*)\n(?! {0,3}>|\s*$)/gm, '$1\n\n'), { breaks: true, gfm: true })
    : escapeHtml(kept).replace(/\n/g, '<br>');
  const html = rawHtml
    .replace(/<li><input checked="" disabled="" type="checkbox">/g, '<li>☑')
    .replace(/<li><input disabled="" type="checkbox">/g, '<li>☐');
  const clean = true
    ? DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP: /^(?:https:|#)/i })
    : escapeHtml(kept);
  const box = document.createElement('div');
  box.innerHTML = clean;
  // Drop structural newline-only text nodes directly inside <li> so
  // `li { white-space: pre-wrap; }` keeps leading spaces without adding
  // extra blank lines around nested lists or loose-list paragraphs.
  box.querySelectorAll('li').forEach(li => {
    for (const child of [...li.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE && /^[ \t]*\n[ \t\n]*$/.test(child.data)) child.remove();
    }
  });
  box.querySelectorAll('img').forEach(img => { img.className = 'body-image'; img.loading = 'lazy'; img.alt = ''; });
  box.querySelectorAll('img[src]').forEach(img => {
    if (!/\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(img.getAttribute('src'))) return;
    const video = document.createElement('video');
    video.className = 'body-image body-video';
    video.setAttribute('src', img.getAttribute('src'));
    video.setAttribute('controls', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('preload', 'metadata');
    img.replaceWith(video);
  });
  // Match the app: a block image has 0 vertical margin; a single newline
  // BEFORE it breaks onto the image line without an extra blank line,
  // while a newline AFTER it (<br>) creates 1 exact line gap below it
  // (matching Flutter's softLineBreak behavior on `text![](img)\nnext`).
  box.querySelectorAll('.body-image').forEach(media => {
    const prev = media.previousSibling;
    if (prev && prev.nodeName === 'BR' && (!prev.previousSibling || prev.previousSibling.nodeName !== 'BR')) prev.remove();
  });
  box.querySelectorAll('p').forEach(node => {
    const cm = /^SHESAYCUSTOM(\d+)$/.exec(node.textContent.trim());
    if (cm && customs[+cm[1]] !== undefined) {
      const panel = document.createElement('div');
      panel.className = 'md-custom';
      panel.innerHTML = bodyHtml(customs[+cm[1]], depth + 1);
      node.replaceWith(panel);
    }
  });
  enhanceCallouts(box);
  enhanceInlineTextNodes(box);
  box.querySelectorAll('a[href]').forEach(a => { a.rel = 'noopener'; });
  // Cloud Service links look as in the app (🔗 name, bold purple) and open
  // that file's share page.
  box.querySelectorAll('a[href^="https://shesayllc.com/file.html?s="]').forEach(a => {
    a.className = 'cloud-link';
    a.textContent = `🔗 ${a.textContent.replace(/^(📁|📎|🔗)\s*/u, '')}`;
  });
  return box.innerHTML;
};
// post_detail_page.dart _buildPostContent: a quoted article
// (`<!--postquote:base64url(JSON {id,title,cover})-->`) is a one-line card
// with its cover and title that opens the quoted post.
const POST_QUOTE_RE = /<!--postquote:([^>]*)-->/g;
const quoteElement = encoded => {
  let data = {};
  try {
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), c => c.charCodeAt(0));
    data = JSON.parse(new TextDecoder().decode(bytes)) || {};
  } catch (_) { data = {}; }
  const id = /^[\w-]+$/.test(String(data.id || '')) ? String(data.id) : '';
  const card = document.createElement(id ? 'a' : 'div');
  card.className = 'post-quote';
  if (id) card.setAttribute('href', `#/post/${id}`);
  const cover = String(data.cover || '');
  if (/^https:\/\//i.test(cover)) {
    const img = document.createElement('img');
    img.setAttribute('src', cover);
    img.setAttribute('alt', '');
    img.setAttribute('loading', 'lazy');
    card.appendChild(img);
  }
  const title = document.createElement('span');
  title.textContent = String(data.title || '');
  card.appendChild(title);
  return card;
};
const bodyHtml = (value, depth = 0) => {
  const normalized = String(value ?? '').replace(/\r\n?/g, '\n');
  const withFootnotes = depth === 0 ? renderFootnotes(normalized) : normalized;
  if (depth > 0 || !POST_QUOTE_RE.test(withFootnotes)) return styledBody(withFootnotes, depth);
  POST_QUOTE_RE.lastIndex = 0;
  const root = document.createElement('div');
  let at = 0;
  const add = text => {
    if (!text.trim()) return;
    const span = document.createElement('div');
    span.innerHTML = styledBody(text, depth);
    while (span.firstChild) root.appendChild(span.firstChild);
  };
  for (const m of withFootnotes.matchAll(POST_QUOTE_RE)) {
    add(withFootnotes.slice(at, m.index));
    root.appendChild(quoteElement(m[1]));
    at = m.index + m[0].length;
  }
  add(withFootnotes.slice(at));
  return root.innerHTML;
};
const styledBody = (withFootnotes, depth = 0) => {
  // Split swipe/collage gallery blocks first, mirroring styledImageBody in
  // the app so galleries keep their exact 8px margin without adding blank
  // lines from surrounding markers.
  const galleryRe = /<!--images:(swipe|collage)-->\s*((?:(?:!\[[^\]]*\]\([^)\s]+\)|<!--video:[^>\s]+-->)\s*)+)<!--\/images-->/g;
  const root = document.createElement('div');
  let at = 0;
  for (const m of withFootnotes.matchAll(galleryRe)) {
    const before = withFootnotes.slice(at, m.index);
    if (before.trim()) {
      const span = document.createElement('div');
      span.innerHTML = renderMarkdownChunk(before, depth);
      while (span.firstChild) root.appendChild(span.firstChild);
    }
    const urls = [...m[2].matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|<!--video:([^>\s]+)-->/g)]
      .map(x => x[1] || x[2]).filter(url => /^https:\/\//i.test(url));
    if (urls.length >= 2) {
      root.appendChild(galleryElement({ layout: m[1], urls }));
    } else if (m[2].trim()) {
      const span = document.createElement('div');
      span.innerHTML = renderMarkdownChunk(m[2], depth);
      while (span.firstChild) root.appendChild(span.firstChild);
    }
    at = m.index + m[0].length;
  }
  const rest = withFootnotes.slice(at);
  if (rest.trim() || !root.childNodes.length) {
    const span = document.createElement('div');
    span.innerHTML = renderMarkdownChunk(rest, depth);
    while (span.firstChild) root.appendChild(span.firstChild);
  }
  return root.innerHTML;
};

export { bodyHtml, layoutGallery, tagHref };
