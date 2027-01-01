// The website's Markdown rules, for the web app and the shared post page.
globalThis.SheSayMarkdown = (() => {
  const RULES = {"inline":"\\\\(?<escaped>[!-/:-@\\[-`{-~])|(?<!`)(?<ticks>`+)(?!`)(?<code>[^\\n]+?)(?<!`)\\k<ticks>(?!`)|\\$\\$(?<math>[^\\n]+?)\\$\\$|(?<![!！])\\[(?<label>[^\\]\\n]+)\\]\\((?<url>(?:[^()\\s]|\\([^()\\s]*\\))+)(?:[ \\t]+\"[^\"\\n]*\")?\\)|(?<address>https?://[^\\s<>()\\[\\]]+)|==(?:(?<colour>🔴|🟠|🟡|🟢|🔵|🟣|🟤|⚪|⚫)[ \\t]*)?(?=[^\\s=])(?<marked>.+?)(?<=[^\\s=])==|(?<!\\*)\\*\\*\\*(?![\\s*])(?<boldItalic>(?:(?!\\*\\*\\*)(?:\\\\.|`[^`\\n]*`|`(?![^`\\n]*`)|[^\\\\`\\n]))+)(?<!\\s)\\*\\*\\*(?!\\*)|(?<!\\*)\\*\\*(?![\\s*])(?<bold>(?:(?!\\*\\*(?!\\*))(?:\\\\.|`[^`\\n]*`|`(?![^`\\n]*`)|[^\\\\`\\n]))+)(?<!\\s)\\*\\*(?!\\*)|(?<![_\\w])__(?![\\s_])(?<bold2>(?:(?!__(?!_))(?:\\\\.|`[^`\\n]*`|`(?![^`\\n]*`)|[^\\\\`\\n]))+)(?<!\\s)__(?![_\\w])|(?<!~)~~(?![\\s~])(?<strike>(?:(?!~~)(?:\\\\.|`[^`\\n]*`|`(?![^`\\n]*`)|[^\\\\`\\n]))+)(?<!\\s)~~(?!~)|(?<![*\\w])\\*(?=[^\\s*])(?<italic>[^*\\n]+?)(?<=[^\\s*])\\*(?![*\\w])|(?<![_\\w])_(?=[^\\s_])(?<italic2>[^_\\n]+?)(?<=[^\\s_])_(?![_\\w])"};
  const mark = new RegExp(RULES.inline, 'g');
  const markHere = new RegExp(RULES.inline, 'y');
  const escapeHtml = text => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const COLOURS = {
    '🔴': 'red', '🟠': 'orange', '🟢': 'green', '🔵': 'blue',
    '🟣': 'purple', '🟤': 'brown', '⚪': 'white', '⚫': 'black',
  };

  // The words of a text without its marks (withoutInlineMarks in the app).
  const plain = text => text.replace(mark, (...args) => {
    const g = args[args.length - 1];
    const words = g.escaped ?? g.code ?? g.math;
    if (words !== undefined) return words;
    const inner = g.boldItalic ?? g.bold ?? g.bold2 ?? g.label ?? g.marked ?? g.strike ?? g.italic ?? g.italic2;
    return inner === undefined ? args[0] : plain(inner);
  });

  // InlineMarksSyntax in the app: marks left as typed are not read again by
  // the library's own rules.
  const tokenizer = function (src, before) {
    const previous = before.length ? before[before.length - 1].raw.slice(-1) : '';
    markHere.lastIndex = previous.length;
    const m = markHere.exec(previous + src);
    const lexer = this.lexer;
    if (!m) return '*_~`['.includes(src[0]) ? { type: 'text', raw: src[0], text: src[0] } : undefined;
    const g = m.groups, raw = m[0];
    const nested = (type, text, more) => ({ type, raw, text, tokens: lexer.inlineTokens(text), ...more });
    if (g.escaped !== undefined) return { type: 'text', raw, text: escapeHtml(g.escaped) };
    if (g.code !== undefined) return { type: 'codespan', raw, text: escapeHtml(g.code) };
    if (g.math !== undefined) return { type: 'text', raw, text: escapeHtml(raw) };
    if (g.address !== undefined) {
      const text = escapeHtml(raw);
      return lexer.state.inLink ? { type: 'text', raw, text } : { type: 'link', raw, text, href: raw, title: null, tokens: [{ type: 'text', raw, text }] };
    }
    if (g.label !== undefined) {
      const inLink = lexer.state.inLink;
      lexer.state.inLink = true;
      const token = nested('link', g.label, { href: g.url, title: null });
      lexer.state.inLink = inLink;
      return token;
    }
    if (g.marked !== undefined) return nested('mark', g.marked, { colour: COLOURS[g.colour] });
    if (g.boldItalic !== undefined) return { type: 'strong', raw, text: g.boldItalic, tokens: [nested('em', g.boldItalic)] };
    const bold = g.bold ?? g.bold2;
    if (bold !== undefined) return nested('strong', bold);
    if (g.strike !== undefined) return nested('del', g.strike);
    return nested('em', g.italic ?? g.italic2);
  };
  const install = marked => marked.use({ extensions: [
    {
      name: 'marks', level: 'inline', tokenizer,
      start: src => { const at = src.search(/[\\*_~`[=$]|https?:/); return at < 0 ? undefined : at; },
    },
    {
      name: 'mark',
      renderer(token) {
        return `<mark class="md-mark${token.colour ? ` md-mark-${token.colour}` : ''}">${this.parser.parseInline(token.tokens)}</mark>`;
      },
    },
  ] });

  // Indented text is text, as in the editor, not a code block.
  const indented = line => {
    const space = /^[ \t]+/.exec(line)?.[0];
    const width = space ? space.replace(/\t/g, '    ').length : 0;
    return width > 3 ? '\u00a0'.repeat(width) + line.slice(space.length) : line;
  };
  return { install, plain, indented, inline: RULES.inline };
})();
