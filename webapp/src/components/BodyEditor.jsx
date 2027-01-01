import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { EditorState, StateField, Prec } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, keymap, placeholder, drawSelection } from '@codemirror/view';
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { Icon } from '../icons.jsx';
import { currentUrl, thumbUrl } from '../media.js';
import { onUploads, pendingUploads } from '../pendingUploads.js';
import { openGalleryViewer } from '../markdown.js';
import { activeHashtagQuery, tagSuggestions, isVideoUrl, POST_LINK_PREFIX, postQuoteToken, readPostQuote } from '../editorTools.js';
import { blocksIn, blockMedia, missingBreaks, galleryToken, mediaTokens, readPlugin, pluginToken, pluginCount, PLUGIN_RE, PLUGIN_MAX, editorMedia } from '../editorFormat.js';
import { bodyMarks, lineKinds, quoteMark } from './bodyMarks.js';
import { CloudPicker } from './CloudPicker.jsx';
import { PluginFrame } from './PluginFrame.jsx';
import { choosePlugin } from './PluginStore.jsx';
import { form, sheet } from './dialogs.jsx';
import { Sheet } from './Sheet.jsx';
import '../markdown.css';

// post_editor_tools.dart: the text of a post or follow-up with its pictures,
// videos, quoted articles and plugins in place, and the app's tools under it
// (Bold, Title, Quote article, Link, Cloud Service, Plugins, # suggestions).
// The text is the editor form of editorFormat.js.
// l10n: boldText title link displayText inputArticleLink linkFormatInvalid articleNotFound quoteArticleFailed quotedArticle insertLink cloudDailyImageLimit ok
const LAYOUTS = { vertical: 'multiImageVertical', swipe: 'multiImageSwipe', collage: 'multiImageCollage' };
// l10n: multiImageStyleTitle multiImageVertical multiImageSwipe multiImageCollage noTitle pluginLimit plugins
const GALLERY_MAX = 50;

const askLayout = () => sheet(done => (
  <Sheet title={t('multiImageStyleTitle')} onClose={() => done(null)}>
    <div class="layout-options">{Object.entries(LAYOUTS).map(([k, label]) => <button key={k} class="settings-row" onClick={() => done(k)}>{t(label)}</button>)}</div>
  </Sheet>
));

function Tile({ url, uploading, onOpen, onRemove }) {
  const src = currentUrl(url);
  return (
    <div class="ed-tile">
      <button type="button" class="ed-tile-open" onClick={onOpen}>
        {isVideoUrl(url)
          ? <><video src={`${src}#t=0.1`} preload="metadata" muted playsInline /><span class="cloud-play" /></>
          : <img src={thumbUrl(url) || src} alt="" draggable={false} onError={e => { if (e.currentTarget.src !== src) e.currentTarget.src = src; }} />}
      </button>
      {uploading && <span class="cloud-uploading">{t('uploadingMask')}</span>}
      {onRemove && <button type="button" class="ed-remove" aria-label={t('delete')} onClick={onRemove}><Icon name="close" size={16} color="#fff" /></button>}
    </div>
  );
}

// A plugin written in place; another block in the same place starts anew.
function PluginEdit({ token, onChange }) {
  const m = [...token.matchAll(PLUGIN_RE)][0];
  const block = m && readPlugin(m[1], m[2]);
  const mine = useRef({ ids: [], key: 0 });
  if (block && !mine.current.ids.includes(block.id)) mine.current = { ids: [block.id], key: mine.current.key + 1 };
  if (!block) return null;
  return <PluginFrame key={mine.current.key} mode="edit" block={block} onChange={next => { mine.current.ids.push(next.id); onChange(pluginToken(next)); }} />;
}

// One block. `edit(token)` replaces it, null removes it with its line.
function Block({ block, gap, viewOnly, edit, above, add }) {
  const [, redraw] = useState(0);
  useEffect(() => onUploads(() => redraw(n => n + 1)), []);
  const waiting = new Set(pendingUploads().map(u => u.url));
  const remove = <button type="button" class="ed-remove" aria-label={t('delete')} onClick={() => edit(null)}><Icon name="close" size={16} color="#fff" /></button>;
  const { urls, layout } = blockMedia(block);
  let content;
  if (block.kind === 'quote') {
    const data = readPostQuote(block.token.slice(14, -3));
    content = <div class="ed-quote-card">{data.cover && <img src={data.cover} alt="" />}<span>{data.title}</span>{!viewOnly && remove}</div>;
  } else if (block.kind === 'plugin') {
    content = <div class="ed-plugin"><PluginEdit token={block.token} onChange={edit} />{!viewOnly && remove}</div>;
  } else if (block.kind === 'video') {
    content = <div class="ed-video"><video src={`${currentUrl(urls[0])}#t=0.1`} controls preload="metadata" playsInline />{!viewOnly && remove}</div>;
  } else {
    const without = i => { const rest = urls.filter((_, j) => j !== i); edit(rest.length ? galleryToken(rest, layout) : null); };
    content = (
      <>
        {layout && <button type="button" class="ed-layout" onClick={async () => { const picked = await askLayout(); if (picked) edit(galleryToken(urls, picked)); }}>{t(LAYOUTS[layout] || LAYOUTS.vertical)}</button>}
        <div class="ed-tiles">
          {urls.map((url, i) => <Tile key={`${url}${i}`} url={url} uploading={waiting.has(url)} onOpen={() => openGalleryViewer(urls, i)} onRemove={!viewOnly && (() => without(i))} />)}
          {!viewOnly && <button type="button" class="ed-add" aria-label={t('insertFileAction')} onClick={() => add(urls, layout || 'vertical')}><span>+</span></button>}
        </div>
      </>
    );
  }
  return <>{gap && !viewOnly && <div class="ed-gap" onClick={above} />}{content}</>;
}

class BlockWidget extends WidgetType {
  constructor(block, gap, host) { super(); this.block = block; this.gap = gap; this.host = host; }
  eq(other) { return other.block.token === this.block.token && other.gap === this.gap; }
  get estimatedHeight() { return { gallery: 142, image: 120, video: 228, quote: 58, plugin: 120 }[this.block.kind]; }
  draw(dom, view) {
    // Where the block is when it is used, not when it was drawn.
    const here = () => blocksIn(view.state.doc.toString()).find(b => b.from === view.posAtDOM(dom));
    const edit = token => {
      const b = here();
      if (!b) return;
      const doc = view.state.doc;
      view.dispatch({ changes: token === null ? { from: b.from, to: Math.min(b.to + 1, doc.length) } : { from: b.from, to: b.to, insert: token }, userEvent: 'input' });
    };
    const above = () => { const b = here(); if (b) { view.dispatch({ changes: { from: b.from, insert: '\n' }, selection: { anchor: b.from }, userEvent: 'input' }); view.focus(); } };
    render(<Block block={this.block} gap={this.gap} viewOnly={this.host.viewOnly} edit={edit} above={above} add={(urls, layout) => this.host.fill(urls, layout, edit)} />, dom);
  }
  toDOM(view) {
    const dom = document.createElement('div');
    dom.className = `ed-block ${this.block.kind}`;
    this.draw(dom, view);
    return dom;
  }
  updateDOM(dom, view) { if (!dom.classList.contains(this.block.kind)) return false; this.draw(dom, view); return true; }
  // Later: Preact cannot take down one tree inside another.
  destroy(dom) { setTimeout(() => render(null, dom)); }
  ignoreEvent() { return true; }
}

const blockField = host => StateField.define({
  create: state => read(state.doc, host),
  update: (value, tr) => (tr.docChanged ? read(tr.newDoc, host) : value),
  provide: field => [
    EditorView.decorations.from(field, value => value.decorations),
    EditorView.atomicRanges.of(view => view.state.field(field).decorations),
  ],
});
function read(doc, host) {
  const blocks = blocksIn(doc.toString());
  const touches = (b, i) => b.from === 0 || blocks[i - 1]?.to === b.from - 1;
  return { blocks, decorations: Decoration.set(blocks.map((b, i) => Decoration.replace({ widget: new BlockWidget(b, touches(b, i), host), block: true }).range(b.from, b.to))) };
}

// Blocks keep lines of their own, and the cursor never rests on one.
const keepLines = field => EditorState.transactionFilter.of(tr => {
  if (tr.docChanged) {
    const breaks = missingBreaks(tr.newDoc.toString());
    if (breaks.length) return [tr, { changes: breaks.map(from => ({ from, insert: '\n' })), sequential: true }];
    return tr;
  }
  const { main } = tr.newSelection;
  if (!tr.selection || !main.empty) return tr;
  const { blocks } = tr.startState.field(field);
  const back = main.head < tr.startState.selection.main.head;
  let at = main.head;
  for (;;) {
    const b = blocks.find(x => x.from <= at && at <= x.to);
    if (!b) break;
    if (back && (b.from === 0)) { at = tr.startState.selection.main.head; if (blocks.some(x => x.from <= at && at <= x.to)) at = blocks.find(x => x.from <= at && at <= x.to).to + 1; break; }
    at = back ? b.from - 1 : b.to + 1;
  }
  return at === main.head ? tr : [tr, { selection: { anchor: at } }];
});

// Typing in a quote: Enter goes on quoting, on an empty last line it leaves;
// Backspace at the start of a line takes the quote away. Next to a block,
// deleting only removes an empty line.
const quoteLine = state => {
  const { main } = state.selection;
  if (!main.empty) return null;
  const line = state.doc.lineAt(main.head);
  return lineKinds(state.doc)[line.number] === 'quote' ? { line, mark: quoteMark(line.text), at: main.head } : null;
};
const enter = view => {
  const q = quoteLine(view.state);
  if (!q || q.at < q.line.from + q.mark.length) return false;
  const next = q.line.number < view.state.doc.lines && /^ {0,3}>/.test(view.state.doc.line(q.line.number + 1).text);
  if (q.line.text.length === q.mark.length && !next) view.dispatch({ changes: { from: q.line.from, to: q.line.to }, userEvent: 'input' });
  else view.dispatch({ changes: { from: q.at, insert: '\n> ' }, selection: { anchor: q.at + 3 }, userEvent: 'input', scrollIntoView: true });
  return true;
};
const erase = (field, forward) => view => {
  const { state } = view, { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head), { blocks } = state.field(field);
  const q = !forward && quoteLine(state);
  if (q && q.at <= q.line.from + q.mark.length) { view.dispatch({ changes: { from: q.line.from, to: q.line.from + q.mark.length }, userEvent: 'delete' }); return true; }
  if (forward ? main.head !== line.to : main.head !== line.from) return false;
  const beside = blocks.find(b => (forward ? b.from === line.to + 1 : b.to === line.from - 1));
  if (!beside) return false;
  // The line after the last block stays.
  if (line.length === 0 && line.number < state.doc.lines) view.dispatch({ changes: { from: line.from, to: line.to + 1 }, userEvent: 'delete' });
  return true;
};

export function BodyEditor({ value, onChange, viewOnly = false, limit = null, allowed = null, plugins = true, actions }) {
  const place = useRef(null), view = useRef(null), host = useRef({ viewOnly }).current;
  const [picking, setPicking] = useState(null); // what gets the picks
  const [tags, setTags] = useState(null);
  const tagTimer = useRef(0);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    const field = blockField(host);
    const watchTag = v => {
      const { main } = v.state.selection;
      clearTimeout(tagTimer.current);
      const line = v.state.doc.lineAt(main.head);
      const q = main.empty && v.hasFocus ? activeHashtagQuery(line.text, main.head - line.from) : null;
      if (!q?.query) { setTags(null); return; }
      tagTimer.current = setTimeout(async () => {
        const items = await tagSuggestions(q.query);
        if (view.current?.state.selection.main.head !== main.head || !items.length) { setTags(null); return; }
        const caret = v.coordsAtPos(line.from + q.start), box = place.current.getBoundingClientRect();
        setTags({ from: line.from + q.start, to: main.head, items, left: Math.max(0, Math.min((caret?.left || box.left) - box.left, box.width - 200)), top: (caret?.bottom || box.top) - box.top + 6 });
      }, 120);
    };
    const v = view.current = new EditorView({
      parent: place.current,
      state: EditorState.create({
        doc: value,
        selection: { anchor: value.length },
        extensions: [
          field, keepLines(field), bodyMarks, history(), EditorView.lineWrapping, drawSelection(),
          EditorState.readOnly.of(viewOnly), EditorView.editable.of(!viewOnly),
          placeholder(t('markdownBody')),
          EditorView.contentAttributes.of({ 'aria-label': t('markdownBody'), autocapitalize: 'sentences', spellcheck: 'true' }),
          Prec.high(keymap.of([{ key: 'Enter', run: enter }, { key: 'Backspace', run: erase(field, false) }, { key: 'Delete', run: erase(field, true) }, { key: 'Mod-b', run: () => { bold(); return true; } }])),
          keymap.of([...historyKeymap, ...defaultKeymap]),
          EditorView.updateListener.of(u => {
            if (u.docChanged) change.current?.(u.state.doc.toString());
            if (u.docChanged || u.selectionSet || u.focusChanged) watchTag(u.view);
          }),
        ],
      }),
    });
    return () => { clearTimeout(tagTimer.current); v.destroy(); view.current = null; };
  }, []);

  const text = () => view.current.state.doc.toString();
  const room = () => (limit === null ? Infinity : Math.max(0, limit - editorMedia(text()).length));
  // Puts text at the cursor (replacing the selection), the cursor after it.
  const put = (insert, { from, to } = view.current.state.selection.main, select = insert.length) => {
    view.current.dispatch({ changes: { from, to, insert }, selection: { anchor: from + select }, userEvent: 'input', scrollIntoView: true });
    view.current.focus();
  };
  const wrap = (left, right, words) => {
    const { from, to } = view.current.state.selection.main;
    put(`${left}${view.current.state.sliceDoc(from, to) || words}${right}`);
  };
  const bold = () => wrap('**', '**', t('boldText'));
  const putLines = lines => {
    const { from, to } = view.current.state.selection.main;
    const before = from > 0 && view.current.state.sliceDoc(from - 1, from) !== '\n' ? '\n' : '';
    put(`${before}${lines.join('\n')}\n`, { from, to });
  };
  const within = urls => { if (urls.length > room()) { toast(t('cloudDailyImageLimit')); return urls.slice(0, room()); } return urls; };
  const insertPicks = async picks => {
    setPicking(null);
    const media = within(picks.filter(p => p.url).map(p => p.url)), links = picks.filter(p => p.markdown).map(p => p.markdown);
    if (!media.length && !links.length) return;
    const layout = media.length > 1 ? await askLayout() : 'vertical';
    if (!layout) return;
    putLines([...(media.length === 1 && isVideoUrl(media[0]) ? [`<!--video:${media[0]}-->`] : mediaTokens(media, layout)), ...links]);
  };
  host.fill = (urls, layout, edit) => setPicking({ only: 'media', max: GALLERY_MAX - urls.length, done: picks => { setPicking(null); const more = within(picks.map(p => p.url)); if (more.length) edit(galleryToken([...urls, ...more], layout)); } });

  const insertLink = async () => {
    const { from, to } = view.current.state.selection.main;
    const values = await form({ title: t('insertLink'), fields: [{ hint: t('displayText'), value: view.current.state.sliceDoc(from, to) }, { hint: t('link'), value: 'https://' }] });
    if (values?.[0] && values[1]) put(`[${values[0]}](${values[1]})`, { from, to });
  };
  const insertQuote = async () => {
    const values = await form({ title: t('quotedArticle'), fields: [{ hint: t('inputArticleLink') }], confirmLabel: t('ok') });
    if (!values?.[0]) return;
    const id = values[0].startsWith(POST_LINK_PREFIX) ? /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(values[0])?.[0] : null;
    if (!id) { toast(t('linkFormatInvalid')); return; }
    const { data: post, error } = await sb.from('posts').select('id,title,cover_image_url').eq('id', id).maybeSingle();
    if (error) { toast(t('quoteArticleFailed')); return; }
    if (!post) { toast(t('articleNotFound')); return; }
    putLines([postQuoteToken({ id: String(post.id), title: String(post.title ?? t('noTitle')), cover: String(post.cover_image_url ?? '') })]);
  };
  const insertPlugin = async () => {
    if (pluginCount(text()) >= PLUGIN_MAX) { toast(t('pluginLimit', { count: PLUGIN_MAX })); return; }
    const plugin = await choosePlugin();
    if (plugin) putLines([pluginToken({ plugin: plugin.id, version: plugin.version, id: crypto.randomUUID(), texts: [], options: {}, choices: 0, max: 1, complete: false })]);
  };
  const pickTag = tag => { put(`#${tag} `, tags); setTags(null); };

  const tool = (icon, label, onClick) => <button type="button" class="ed-tool" title={label} aria-label={label} onMouseDown={e => e.preventDefault()} onClick={onClick}><Icon name={icon} size={20} color="#000" /></button>;
  return (
    <>
      <div class={`body-editor${viewOnly ? ' view-only' : ''}`} ref={place}
        onClick={e => { if (e.target === place.current && !viewOnly) { view.current.dispatch({ selection: { anchor: view.current.state.doc.length } }); view.current.focus(); } }}>
        {tags && (
          <div class="tag-menu" style={{ left: `${tags.left}px`, top: `${tags.top}px` }}>{tags.items.map(it => (
            <button key={it.tag} type="button" onMouseDown={e => e.preventDefault()} onClick={() => pickTag(it.tag)}>{it.tag}<small>{it.count}</small></button>
          ))}</div>
        )}
      </div>
      {!viewOnly && (
        <div class="ed-bar">
          {tool('formatBold', t('bold'), bold)}
          {tool('title', t('title'), () => wrap('\n## ', '\n', t('title')))}
          {tool('formatQuote', t('quote'), insertQuote)}
          {tool('link', t('link'), insertLink)}
          {tool('cloudOutlined', t('insertFileAction'), () => setPicking({ done: insertPicks }))}
          {plugins && tool('deblur', t('plugins'), insertPlugin)}
          <span class="spacer" />
          {actions}
        </div>
      )}
      {picking && <CloudPicker only={picking.only} max={picking.max || 0} allowed={allowed} onClose={() => setPicking(null)} onPick={picking.done} />}
    </>
  );
}
