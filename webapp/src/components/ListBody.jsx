import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bodyHtml } from '../markdown.js';
import { loadVerdicts, mediaView, onVerdicts, verdictKnown } from '../media.js';
import { endAt, linesNeeded, linesOf, niceLineCut, previewStart } from '../listPreview.js';
import '../markdown.css';

// post_body_preview.dart: the start of a post's text in a list row, drawn by
// the post page's own renderer. `original` is the author's text when `text`
// is its translation: the cut is worked out on it, so the row keeps its
// height in either language.
export function ListBody({ text, original, maxLines, gap }) {
  const outer = useRef(null);
  const [width, setWidth] = useState(0);
  const [, checked] = useState(0);
  const html = useMemo(() => bodyHtml(previewStart(text, maxLines)), [text, maxLines]);
  const originalHtml = useMemo(() => (original && original !== text ? bodyHtml(previewStart(original, maxLines)) : ''), [original, text, maxLines]);

  useLayoutEffect(() => {
    const seen = new ResizeObserver(() => setWidth(outer.current?.clientWidth || 0));
    seen.observe(outer.current);
    setWidth(outer.current.clientWidth);
    return () => seen.disconnect();
  }, []);
  // Links to files that are still in review or rejected are for their owner.
  const fileLinks = [...html.matchAll(/href="(https:\/\/shesayllc\.com\/file\.html\?s=[^"]+)"/g)].map(m => m[1]);
  const known = fileLinks.every(verdictKnown);
  useLayoutEffect(() => {
    if (known) return undefined;
    const stop = onVerdicts(() => checked(n => n + 1));
    loadVerdicts(fileLinks);
    return stop;
  }, [html, known]);

  useLayoutEffect(() => {
    const box = outer.current;
    if (!width) return;
    const draw = source => {
      box.style.height = '';
      const root = document.createElement('div');
      root.innerHTML = source;
      root.querySelectorAll('a').forEach(a => {
        a.tabIndex = -1;
        if (a.classList.contains('cloud-link') && (!verdictKnown(a.getAttribute('href')) || mediaView(a.getAttribute('href')) === 'hidden')) a.remove();
      });
      box.replaceChildren(root);
      return { root, lines: linesOf(root, linesNeeded(maxLines)) };
    };
    let count = null, height = null;
    if (originalHtml) {
      const { root, lines } = draw(originalHtml);
      count = Math.max(1, Math.min(niceLineCut(lines, maxLines), lines.length));
      height = count < lines.length ? lines[count - 1].bottom : root.offsetHeight;
    }
    const { root, lines } = draw(html);
    let cut = count === null ? niceLineCut(lines, maxLines) : Math.min(count, lines.length);
    if (height !== null) while (cut > 1 && (lines[cut - 1].bottom > height + 1 || (cut < lines.length && lines[cut - 1].blank))) cut--;
    if (cut < lines.length) endAt(root, lines[cut - 1]);
    if (height !== null) box.style.height = `${height}px`;
  }, [html, originalHtml, width, maxLines, known]);

  return <div class="post-body list-body" ref={outer} style={{ marginTop: `${gap}px` }} />;
}

// follow_up_preview.dart: a follow-up as plain words on one run.
const plain = new Map();
export function followUpText(source) {
  if (plain.has(source)) return plain.get(source);
  const box = document.createElement('template');
  box.innerHTML = bodyHtml(String(source || '').replace(/<!--[^]*?(?:-->|$)/g, ' '));
  box.content.querySelectorAll('img, video').forEach(n => n.remove());
  box.content.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, td, th, br, hr, div').forEach(n => n.after(' '));
  const text = box.content.textContent.replace(/\s+/g, ' ').trim();
  if (plain.size >= 256) plain.delete(plain.keys().next().value);
  plain.set(source, text);
  return text;
}
