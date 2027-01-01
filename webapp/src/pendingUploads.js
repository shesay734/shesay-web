// pending_uploads.dart: a picture, video or file has its address before it is
// stored, so it can be put into a text or used as a cover, avatar or
// background at once. Requests that name it wait until it is stored
// (sendWaiting, the Supabase client's fetch), so nothing is ever saved with a
// picture the server does not have. Drafts are the exception (asDraft).
const items = new Map(); // by file name: unique, and the same in an address and in JSON
const previews = new Map(); // file name → the picked file itself, for this visit
const listeners = new Set();
const RETRY_MS = 3000, RETRY_FOR_MS = 120000;
const nameOf = url => String(url).slice(String(url).lastIndexOf('/') + 1);
const pause = ms => new Promise(done => setTimeout(done, ms));
const changed = () => { remember(); listeners.forEach(fn => fn()); };
export const onUploads = fn => { listeners.add(fn); return () => listeners.delete(fn); };

// `send` again while the connection is lost (fetch throws a TypeError), for up
// to two minutes.
async function outlast(send, keepTrying) {
  let until = 0;
  for (;;) {
    try { return await send(); } catch (error) {
      if (!(error instanceof TypeError) || !keepTrying()) throw error;
      until ||= Date.now() + RETRY_FOR_MS;
      if (Date.now() > until) throw error;
      await pause(RETRY_MS);
    }
  }
}

export class PendingUpload {
  // send(again): stores it; `again` after a failed try, which may have left
  // the file there.
  constructor({ url, kind, name, size, folderId = null, preview = null, send }) {
    Object.assign(this, { id: crypto.randomUUID(), url, kind, name, size, folderId, preview, send });
    this.inserted = false; // used somewhere: kept after a failure, tried again when that is saved
    this.keepTrying = false;
    this.failed = false;
    this.row = null; // the stored file
    this.running = null;
    items.set(nameOf(url), this);
    if (preview) previews.set(nameOf(url), preview);
    changed();
  }

  store() { return (this.running ||= this.run()); }

  async run() {
    try {
      await outlast(async () => {
        try { this.row = await this.send(this.failed); } catch (error) { this.failed = true; throw error; }
      }, () => this.keepTrying);
      items.delete(nameOf(this.url));
    } catch (error) {
      this.running = null;
      if (!this.inserted) items.delete(nameOf(this.url));
      throw error;
    } finally { changed(); }
  }
}

const namedIn = text => [...items].filter(([name]) => String(text).includes(name)).map(([, item]) => item);
export const usesPending = text => items.size > 0 && namedIn(text).length > 0;
export const pendingUploads = () => [...items.values()].filter(u => u.running).reverse(); // newest first
// The picked file while (and after) it is stored: no download of one's own picture.
export const previewOf = url => (previews.size ? previews.get(nameOf(url)) : undefined);

// Waits until what the text uses is stored; a lost connection is waited out.
export const stored = text => Promise.all(namedIn(text).map(u => { u.keepTrying = true; return u.store(); }));
export const keepTrying = text => namedIn(text).forEach(u => { u.keepTrying = true; });

// How a request goes: a draft does not wait for its pictures; what is sent
// after its editor has closed waits out a lost connection.
const DRAFT = 'x-shesay-draft', KEEP = 'x-shesay-keep';
export const asDraft = request => request.setHeader(DRAFT, '1');
export const untilSent = request => request.setHeader(KEEP, '1');

export async function sendWaiting(input, init = {}) {
  const headers = new Headers(init.headers);
  const draft = headers.has(DRAFT), keep = headers.has(KEEP);
  headers.delete(DRAFT); headers.delete(KEEP);
  const url = String(input?.url || input);
  // get_media_verdicts only asks how pictures on screen are to be shown.
  if (items.size && !draft && !url.includes('/rpc/get_media_verdicts')) {
    const query = decodeURIComponent(url.split('?')[1]?.replace(/%(?![0-9a-f]{2})/gi, '%25') || '');
    await Promise.all(namedIn(`${query}\n${typeof init.body === 'string' ? init.body : ''}`).map(u => u.store()));
  }
  return outlast(() => fetch(input, { ...init, headers }), () => keep);
}

// Uploads end with the page: what was still on its way when a page closed may
// never arrive. Kept per page, whose lock tells whether it is still open.
const KEY = 'shesay.web.pending-uploads';
const PAGE = crypto.randomUUID();
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
let lost = new Set();
let locked = false;
function remember() {
  const all = read();
  if (items.size) all[PAGE] = [...items.keys()]; else delete all[PAGE];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (_) { /* no storage: nothing to clean up */ }
  if (!locked && items.size && navigator.locks) { locked = true; navigator.locks.request(`uploads-${PAGE}`, () => new Promise(() => {})); }
}
// Finds out which pictures were lost; `have(names)` gives the ones the server has.
let checking = null;
export const findLost = have => (checking ||= (async () => {
  const all = read();
  const held = navigator.locks ? new Set((await navigator.locks.query()).held.map(l => l.name)) : new Set();
  const closed = Object.keys(all).filter(page => page !== PAGE && !held.has(`uploads-${page}`));
  const names = [...new Set(closed.flatMap(page => all[page]))];
  if (!names.length) return;
  const there = await have(names);
  lost = new Set(names.filter(name => !there.has(name)));
  const now = read();
  closed.forEach(page => delete now[page]);
  if (lost.size) now.lost = [...lost];
  localStorage.setItem(KEY, JSON.stringify(now));
})().catch(() => { checking = null; }));
export const isLost = url => !!url && lost.has(nameOf(url));
// A kept text without its lost pictures, for the editor.
export const withoutLost = text => (!lost.size ? text : text
  .replace(/!\[[^\]]*\]\(([^)\s]+)\)\n?|<!--video:([^>\s]+)-->\n?/g, (m, image, video) => (isLost(image || video) ? '' : m))
  .replace(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g, (m, url) => (isLost(url) ? '' : m))
  .replace(/<!--images:\w+-->\s*<!--\/images-->\n?/g, ''));

// Closing the page would end uploads that something uses.
addEventListener('beforeunload', e => { if ([...items.values()].some(u => u.inserted && u.running)) e.preventDefault(); });
