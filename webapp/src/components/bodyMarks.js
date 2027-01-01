import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import '../../../markdown-rules.js';
import { HASHTAG_RE } from '../editorTools.js';

// cloud_file_actions.dart CloudLinkEditingController: the Markdown of a text
// shows its style while it is written. The marks themselves are hidden and
// come back where the cursor is, so they can be edited.
const INLINE = new RegExp(`(?<image>!\\[[^\\]\\n]*\\]\\([^)\\n]*\\))|${globalThis.SheSayMarkdown.inline}`, 'g');
const HEADING = /^( {0,3}(#{1,6})[ \t]+)(.*?)([ \t]+#+[ \t]*)?$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const CALLOUT = /^ {0,3}> ?\[![A-Za-z]+\]/;
const FENCE = /^[ \t]{0,3}(```|~~~)/;
const COLOURS = { '🔴': 'red', '🟠': 'orange', '🟢': 'green', '🔵': 'blue', '🟣': 'purple', '🟤': 'brown', '⚪': 'white', '⚫': 'black' };

class RuleWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const el = document.createElement('span'); el.className = 'ed-rule'; return el; }
}
class LinkIcon extends WidgetType {
  eq() { return true; }
  toDOM() { const el = document.createElement('span'); el.className = 'ed-link'; el.textContent = '🔗'; return el; }
}
const hide = Decoration.replace({});
const rule = Decoration.replace({ widget: new RuleWidget() });
const linkIcon = Decoration.replace({ widget: new LinkIcon() });

// What each line is, read from the top: 'code', 'quote' or nothing.
export function lineKinds(doc) {
  const kinds = [];
  let fence = null, raw = false;
  for (let i = 1; i <= doc.lines; i++) {
    const text = doc.line(i).text, mark = FENCE.exec(text)?.[1];
    if (fence) { kinds[i] = 'code'; if (mark === fence) fence = null; raw = false; continue; }
    if (mark) { fence = mark; kinds[i] = 'code'; raw = false; continue; }
    if (!QUOTE.test(text)) { raw = false; continue; }
    if (CALLOUT.test(text)) raw = true;
    kinds[i] = raw ? 'callout' : 'quote';
  }
  if (fence) for (let i = doc.lines; kinds[i] === 'code'; i--) kinds[i] = undefined; // never closed: text
  return kinds;
}
export const quoteMark = text => QUOTE.exec(text)?.[0] || '';

function decorate(view, kinds) {
  const found = [];
  const add = (from, to, deco) => { if (to > from) found.push({ from, to, deco }); };
  const cls = (from, to, name) => add(from, to, Decoration.mark({ class: name }));
  const { main } = view.state.selection;
  const touched = (from, to) => view.hasFocus && main.from <= to && main.to >= from;
  const inline = (text, at) => {
    for (const m of text.matchAll(INLINE)) {
      const g = m.groups, from = at + m.index, to = from + m[0].length;
      const marks = (before, after) => { if (touched(from, to)) return; add(from, from + before, hide); add(to - after, to, hide); };
      const inside = (before, after) => inline(text.slice(m.index + before, m.index + m[0].length - after), from + before);
      if (g.image !== undefined) continue;
      if (g.address !== undefined) cls(from, to, 'ed-link');
      else if (g.escaped !== undefined) marks(1, 0);
      else if (g.code !== undefined) { cls(from, to, 'ed-code'); marks(g.ticks.length, g.ticks.length); }
      else if (g.math !== undefined) cls(from, to, 'ed-code');
      else if (g.label !== undefined) {
        const start = from + 1, end = start + g.label.length;
        cls(start, end, 'ed-link');
        const icon = /^(📁|📎)/u.exec(g.label)?.[0].length || 0;
        if (!touched(from, to)) { add(from, start, hide); if (icon) add(start, start + icon, linkIcon); add(end, to, hide); }
        inline(g.label.slice(icon), start + icon);
      } else if (g.marked !== undefined) {
        const before = m[0].length - 2 - g.marked.length;
        cls(from + before, to - 2, `ed-mark ${COLOURS[g.colour] || ''}`);
        marks(before, 2); inside(before, 2);
      } else if (g.boldItalic !== undefined) { cls(from, to, 'ed-bold'); cls(from + 3, to - 3, 'ed-italic'); marks(3, 3); inside(3, 3); }
      else if (g.strike !== undefined) { cls(from + 2, to - 2, 'ed-strike'); marks(2, 2); inside(2, 2); }
      else if (g.bold !== undefined || g.bold2 !== undefined) { cls(from, to, 'ed-bold'); marks(2, 2); inside(2, 2); }
      else { cls(from + 1, to - 1, 'ed-italic'); marks(1, 1); inside(1, 1); }
    }
  };
  for (const { from, to } of view.visibleRanges) {
    for (let at = from; at <= to;) {
      const line = view.state.doc.lineAt(at);
      at = line.to + 1;
      const { text } = line, kind = kinds[line.number];
      const row = name => found.push({ from: line.from, to: line.from, deco: Decoration.line({ class: name }) });
      if (/^<!--/.test(text)) continue;
      if (kind === 'code') { row('ed-code'); continue; }
      let body = text, start = line.from;
      if (kind === 'quote') {
        const mark = quoteMark(text);
        row('ed-quote');
        add(line.from, line.from + mark.length, hide);
        body = text.slice(mark.length); start += mark.length;
      } else if (kind === 'callout') row('ed-quote');
      if (RULE.test(body)) {
        if (touched(start, line.to)) cls(start, line.to, 'ed-marker'); else add(start, line.to, rule);
        continue;
      }
      const head = HEADING.exec(body);
      if (head) {
        row(`ed-h${head[2].length}`);
        if (!touched(start, line.to)) { add(start, start + head[1].length, hide); if (head[4]) add(line.to - head[4].length, line.to, hide); }
      }
      inline(body, start);
      for (const m of body.matchAll(HASHTAG_RE)) if (!/^[0-9_-]+$/.test(m[1])) cls(start + m.index, start + m.index + m[0].length, 'ed-tag');
      for (const m of body.matchAll(/%{2,}|\[\^[^\]\s]+\]:?|\||\[![A-Za-z]+\]/g)) cls(start + m.index, start + m.index + m[0].length, 'ed-marker');
    }
  }
  return Decoration.set(found.map(f => f.deco.range(f.from, f.to)), true);
}

export const bodyMarks = ViewPlugin.fromClass(class {
  constructor(view) { this.kinds = lineKinds(view.state.doc); this.decorations = decorate(view, this.kinds); }
  update(u) {
    if (u.docChanged) this.kinds = lineKinds(u.state.doc);
    if (u.docChanged || u.selectionSet || u.focusChanged || u.viewportChanged) this.decorations = decorate(u.view, this.kinds);
  }
}, { decorations: plugin => plugin.decorations });
