import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { session } from '../sb.js';
import { toast } from '../ui.js';
import { go } from '../router.js';
import { pluginPage, pluginAnswer, publicInfo, pluginDocument } from '../plugins.js';

// plugin_view.dart: a plugin's own page in the plugin's place. mode 'edit':
// written in the editor, onChange gets the block; 'view': read in a post,
// whose readers can answer; 'store': the whole screen, offers `plugins` and
// onClose gets the chosen one.
export function PluginFrame({ block, mode, postId, updateId, plugins, onChange, onClose, onFailed }) {
  const frame = useRef(null);
  const [page, setPage] = useState(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(false);
  const [height, setHeight] = useState(0);
  const store = mode === 'store';
  // Editing: the block's id when it was loaded, the one it gets when counting
  // starts again, and the block as last written.
  const ids = useRef({ first: block.id, next: crypto.randomUUID() });
  const now = useRef({ block });
  const data = { texts: block.texts, options: block.options };
  const known = useRef(JSON.stringify(data));
  const post = message => frame.current?.contentWindow?.postMessage(message, '*');

  useEffect(() => {
    let live = true;
    pluginPage(block.plugin, block.version)
      .then(html => live && setPage(pluginDocument(html, { mode, language: lang, block: data })))
      .catch(() => { if (live) { setFailed(true); onFailed?.(); } });
    return () => { live = false; };
  }, [block.plugin, block.version]);
  // The same block in other words (a translation, or undone); not what the
  // page itself is just writing.
  const writing = useRef(false);
  useLayoutEffect(() => {
    now.current.block = block;
    const text = JSON.stringify(data);
    if (writing.current) known.current = text;
    else if (shown && text !== known.current) { known.current = text; post({ block: data }); }
  }, [shown, block]);

  const change = d => {
    const next = {
      plugin: block.plugin, version: block.version, id: d.restart === true ? ids.current.next : ids.current.first, texts: (d.texts || []).map(String), options: d.options,
      choices: Number(d.choices) || 0, max: Number(d.max) || 1, complete: d.complete !== false,
    };
    writing.current = true;
    onChange?.(next);
    writing.current = false;
  };
  const answer = async choices => {
    if (!session()) { toast(t('needLoginFirst')); return null; }
    try { return await pluginAnswer({ postId, updateId, blockId: now.current.block.id, choices }); } catch (error) {
      toast(t(error.code === '42501' ? 'bindPhoneOrEmailFirst' : error.code ? 'opFailed' : 'networkFailedTryLater'));
      throw error;
    }
  };
  const open = (kind, id) => {
    if (kind === 'link') { if (String(id).startsWith('https://')) window.open(id, '_blank', 'noopener'); return; }
    if (['user', 'group', 'post', 'publication'].includes(kind)) go(`/${kind}/${encodeURIComponent(id)}`);
  };
  const call = (method, args) => {
    switch (method) {
      case 'shown': setShown(true); break;
      case 'height': if (!store) setHeight(Math.min(2000, Math.max(1, Number(args[0]) || 1))); break;
      case 'cancel': if (store) onClose(null); break;
      case 'plugins': return store ? plugins.map(({ id, names, icon }) => ({ id, names, icon })) : null;
      case 'pick': if (store) onClose(plugins.find(p => p.id === args[0]) || null); break;
      case 'change': if (mode === 'edit') change(args[0] || {}); break;
      case 'answers': return postId ? pluginAnswer({ postId, updateId, blockId: now.current.block.id }) : null;
      case 'answer': return postId ? answer(args[0].map(Number)) : null;
      case 'info': return publicInfo(String(args[0]), String(args[1]));
      case 'open': if (mode === 'view') open(args[0], args[1]); break;
    }
    return null;
  };
  const latest = useRef(call);
  latest.current = call;
  useEffect(() => {
    const on = async e => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data?.method) return;
      const { id, method, args = [] } = e.data;
      try { const value = await latest.current(method, args); if (id) post({ reply: [id, true, value ?? null] }); }
      catch (_) { if (id) post({ reply: [id, false, 'failed'] }); }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, []);

  if (failed) return store ? null : <div class="plugin-texts">{block.texts.join('\n')}</div>;
  return (
    <div class={`plugin-place ${mode}`}>
      {!shown && <span class="plugin-dots" aria-hidden="true"><i /><i /><i /></span>}
      {page && <iframe ref={frame} sandbox="allow-scripts" srcdoc={page} title={block.plugin} style={{ height: store ? '100%' : `${height || 1}px`, opacity: shown ? 1 : 0 }} />}
    </div>
  );
}
