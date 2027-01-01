import { sb } from './sb.js';

// plugins.dart: the plugins are on the server (tables plugins and
// plugin_versions); nothing about them is built into the site.
const API = 1;
export async function pluginStore() {
  const { data, error } = await sb.from('plugins').select('id,names,icon,version').eq('status', 'listed').lte('api', API).order('position').order('id');
  if (error) throw error;
  return data;
}
const pages = new Map(); // kept for this visit
export async function pluginPage(id, version) {
  const key = `${id}:${version}`;
  if (pages.has(key)) return pages.get(key);
  const { data, error } = await sb.from('plugin_versions').select('html').eq('plugin_id', id).eq('version', version).maybeSingle();
  if (error || !data) throw error || new Error('missing');
  pages.set(key, data.html);
  return data.html;
}
export async function pluginAnswer({ postId, updateId = null, blockId, choices = null }) {
  const { data, error } = await sb.rpc('plugin_answer', { p_post: postId, p_update: updateId, p_block: blockId, p_choices: choices });
  if (error) throw error;
  return data;
}
// Public facts only; null when it doesn't exist or can't be seen.
const INFO = {
  user: ['profiles', 'nickname', 'avatar_url', 'bio'], group: ['tea_rooms', 'name', 'avatar_url', 'description'],
  post: ['reader_post_view', 'title', 'cover_image_url', 'summary'], publication: ['', 'title', 'cover_image_url', 'summary'],
};
export async function publicInfo(kind, id) {
  const [table, name, image, text] = INFO[kind];
  const { data: row, error } = kind === 'publication'
    ? await sb.rpc('get_publication_reader_row', { target_publication_id: id })
    : await sb.from(table).select(`id,${name},${image},${text}`).eq('id', id).maybeSingle();
  if (error) throw error;
  const data = Array.isArray(row) ? row[0] : row;
  return data && { id: data.id, name: data[name], image: data[image], text: data[text] };
}

// plugin_page.dart: what a plugin's page is given (its interface is described
// there). It runs in a sandboxed frame: no network, no cookies, no way into
// the site; messages are its only way out.
export function pluginDocument(html, { mode, language, block }) {
  const setup = JSON.stringify({ mode, lang: language, block }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="${language}"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https://media.shesayllc.com">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{--top:0px;--bottom:0px}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{margin:0;padding:0;background:transparent}body{margin-right:1px;font-family:sans-serif;color:#000;overflow-wrap:anywhere}</style>
<script>
(()=>{const setup=${setup},waiting=new Map();let next=1,draw;
const send=(method,...args)=>parent.postMessage({method,args},'*');
const ask=(method,...args)=>new Promise((done,fail)=>{const id=next++;waiting.set(id,{done,fail});parent.postMessage({id,method,args},'*')});
const size=()=>send('height',Math.ceil(document.body.getBoundingClientRect().height));
window.SheSay=Object.freeze({mode:setup.mode,lang:setup.lang,
start(f){const again=draw;draw=f;f(setup.block);if(again)return;new ResizeObserver(size).observe(document.body);size();send('shown')},
change:block=>send('change',block),cancel:()=>send('cancel'),plugins:()=>ask('plugins'),pick:id=>send('pick',id),answers:()=>ask('answers'),answer:choices=>ask('answer',choices),
info:(kind,id)=>ask('info',kind,id),open:(kind,id)=>send('open',kind,id)});
addEventListener('message',e=>{if(e.source!==parent)return;const {reply,block}=e.data;
if(block)return draw&&draw(block);const [id,ok,value]=reply,w=waiting.get(id);waiting.delete(id);if(w)ok?w.done(value):w.fail(new Error(value))});
})();
</script></head><body>
${html}
</body></html>`;
}
