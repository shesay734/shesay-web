// The rules of a list row's text (ui_common.dart, post_body_preview.dart):
// how many lines it gets and where it is cut.

// Up to 10 lines without pictures; with them 6, fewer the taller the picture.
export function previewLineCount({ images, ratio, hasTitle }) {
  if (!images) return 10;
  const shown = images === 1 ? listRatio(ratio || 1) : 1.6;
  const lines = shown >= 1.6 ? 6 : shown >= 1.3 ? 5 : shown >= 1.1 ? 4 : shown >= 0.9 ? 3 : shown >= 0.75 ? 2 : shown >= 0.7 ? 1 : 0;
  return hasTitle ? lines : Math.max(1, lines);
}

// A picture keeps its shape; only a very tall (beyond 1 : 2) or very wide one
// (beyond 3 : 1) is cropped, to the golden ratio.
export const listRatio = ratio => (ratio < 0.48 ? 0.618 : ratio > 3.02 ? 1 / 0.618 : ratio);

const RANGE = 3; // how far a cut may move to end at a paragraph
const EMPTY = 3; // more empty lines in a row end the preview before them
export const linesNeeded = max => max + RANGE + EMPTY + 2;
const blank = line => !line.replace(/[\s\u200b\u200c\u200d\u2060\ufeff]/g, '');

// Only what a row can show is laid out.
export function previewStart(text, max) {
  let lines = text.split('\n');
  while (lines.length && blank(lines[0])) lines.shift();
  while (lines.length && blank(lines[lines.length - 1])) lines.pop();
  const shown = lines.slice(0, max + RANGE + EMPTY + 6).join('\n');
  if (shown.length <= 2800) return shown;
  const end = shown.indexOf('\n', 2800);
  return end >= 0 && end <= 2960 ? shown.slice(0, end) : [...shown].slice(0, 2800).join('');
}

// niceLineCut: at the paragraph end nearest the limit, else at the limit.
export function niceLineCut(lines, limit) {
  const cut = lines.length <= limit ? limit : nearLimit(lines, limit);
  const shown = Math.min(cut, lines.length);
  for (let start = 1; start < shown; start++) {
    if (!lines[start].blank || lines[start - 1].blank) continue;
    let end = start;
    while (end < lines.length && lines[end].blank) end++;
    if (end - start > EMPTY) return start;
    start = end;
  }
  return cut;
}
function nearLimit(lines, limit) {
  let best = null;
  for (let cut = Math.max(1, limit - RANGE); cut <= Math.min(lines.length, limit + RANGE); cut++) {
    if (lines[cut - 1].paragraphEnd && (best === null || Math.abs(cut - limit) < Math.abs(best - limit))) best = cut;
  }
  if (best !== null) return best;
  let cut = limit;
  while (cut > 1 && lines[cut - 1].blank) cut--;
  return cut;
}

// The lines of `root` as laid out, from the top, at least `most` when it has
// them: where each ends in the text, and its bottom from the top of `root`.
export function linesOf(root, most) {
  const top = root.getBoundingClientRect().top;
  const range = document.createRange();
  const found = [];
  let count = 0, bottom = -Infinity;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && count < most; node = walker.nextNode()) {
    range.selectNodeContents(node);
    const parts = [];
    for (const r of range.getClientRects()) {
      if (!r.height) continue;
      const last = parts[parts.length - 1];
      if (last && r.top < last.bottom - 1) { last.right = Math.max(last.right, r.right); continue; }
      parts.push({ top: r.top, bottom: r.bottom, right: r.right });
    }
    const height = parseFloat(getComputedStyle(node.parentElement).lineHeight) || 0;
    let start = 0;
    parts.forEach((part, i) => {
      const end = i + 1 < parts.length ? offsetBelow(range, node, start, parts[i + 1].top - 1) : node.length;
      const words = node.data.slice(start, end);
      start = end;
      const middle = (part.top + part.bottom) / 2, half = Math.max(height, part.bottom - part.top) / 2;
      const line = { node, end, right: part.right, top: middle - half - top, bottom: middle + half - top, blank: blank(words) };
      line.paragraphEnd = !line.blank && (words.endsWith('\n') || (i === parts.length - 1 && endsParagraph(node, root)));
      if (line.top >= bottom - 1) count++;
      bottom = Math.max(bottom, line.bottom);
      found.push(line);
    });
  }
  // Texts beside each other (table cells, styled words) are one line.
  const lines = [];
  for (const line of found.sort((a, b) => a.top - b.top)) {
    const before = lines[lines.length - 1];
    if (!before || line.top >= before.bottom - Math.min(line.bottom - line.top, before.bottom - before.top) / 2) { lines.push(line); continue; }
    const empty = before.blank && line.blank, low = Math.max(before.bottom, line.bottom);
    if (line.right >= before.right) Object.assign(before, line, { top: before.top });
    before.blank = empty;
    before.bottom = low;
  }
  return lines;
}
// The first character of `node` from `from` that is drawn below `y`.
function offsetBelow(range, node, from, y) {
  let low = from + 1, high = node.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    let at = middle, rect;
    do { range.setStart(node, at); range.setEnd(node, at + 1); rect = range.getBoundingClientRect(); at++; } while (!rect.height && at < high);
    if (rect.height && rect.top >= y) high = middle; else low = middle + 1;
  }
  return low;
}
const INLINE = /^(A|B|STRONG|I|EM|S|DEL|CODE|MARK|SPAN|U|SUP|SUB)$/;
function endsParagraph(node, root) {
  while (!node.nextSibling && node.parentNode !== root && INLINE.test(node.parentNode.nodeName)) node = node.parentNode;
  const next = node.nextSibling;
  return !next || (next.nodeType === Node.ELEMENT_NODE && !INLINE.test(next.nodeName));
}

// Ends `root` with "…" at the end of `line`; nothing of it is left after.
export function endAt(root, line) {
  const { node } = line;
  const rest = document.createRange();
  rest.setStart(node, line.end);
  rest.setEnd(root, root.childNodes.length);
  rest.deleteContents();
  const words = [...node.data.trimEnd()];
  node.data = `${words.join('')}…`;
  const top = root.getBoundingClientRect().top;
  const range = document.createRange();
  const over = () => { range.setStart(node, node.length - 1); range.setEnd(node, node.length); return range.getBoundingClientRect().bottom - top > line.bottom + 2; };
  while (words.length > 1 && over()) { words.pop(); node.data = `${words.join('').trimEnd()}…`; }
}
