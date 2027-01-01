import { t } from './i18n.js';
import { toast } from './ui.js';
import { usesPending, stored, keepTrying } from './pendingUploads.js';

// upload_notice.dart / notification_banner.dart: publishing something whose
// pictures are still uploading goes on after its editor has closed, and a
// notice at the top of the page tells how it goes.
let node = null, timer = 0, running = 0;
function show(title, body, ms) {
  if (!node) {
    node = document.createElement('div');
    node.className = 'top-notice';
    node.setAttribute('role', 'status');
    document.body.append(node);
  }
  const line = (tag, text) => { const el = document.createElement(tag); el.textContent = text; return el; };
  node.replaceChildren(line('strong', title), ...(body ? [line('span', body)] : []));
  node.classList.remove('gone');
  clearTimeout(timer);
  // Others still uploading: the notice comes back after this message.
  if (ms) timer = setTimeout(() => (running ? hold() : node.classList.add('gone')), ms);
}
const hold = () => show(t('uploadingKeepAppOpen'));

function finish(title, body) {
  running--;
  if (title) show(title, body, 4000);
  else if (running) hold(); else node?.classList.add('gone');
}
// The editor of `content` has closed.
export function editorClosed(content) {
  keepTrying(content);
  running++;
  hold();
  return { done: () => finish(t('uploadedAndPublished')), failed: message => finish(message, t('savedToDrafts')) };
}

// Pictures picked in Cloud Service put to use on a page (an avatar, a
// background, …): the page shows them at once, `save` follows when they are
// stored, wherever the user is by then. `spot` is what they are for: a later
// pick for it replaces one that is still uploading. `done` / `failed(error)`
// give the message; answers whether it was saved.
const latest = new Map();
export async function usePictures(urls, { spot, save, done, failed }) {
  const pick = Symbol(spot);
  latest.set(spot, pick);
  const used = urls.join('\n'), waits = usesPending(used);
  if (waits) { running++; hold(); }
  let message = done, saved = false;
  try {
    await stored(used);
    if (latest.get(spot) === pick) { await save(); saved = true; } else message = null;
  } catch (error) { message = failed(error); }
  if (waits) finish(message); else if (message) toast(message);
  return saved;
}
