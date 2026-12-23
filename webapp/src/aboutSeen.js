import { sb } from './sb.js';

// about_us_seen.dart: whether the About Us text (site_config about_us_text,
// edited in SheAdmin) changed since this browser last showed the About Us
// page. Only a fingerprint of the text is kept; the first time there is
// none, the current text counts as seen, so the dot shows after the next edit.
const KEY = 'about_us_seen_hash';
const listeners = new Set();
let hasNew = false;
const set = v => { hasNew = v; listeners.forEach(fn => fn(v)); };
export const onAboutNew = fn => { listeners.add(fn); fn(hasNew); return () => listeners.delete(fn); };

async function fingerprint(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function loadAboutText() {
  const { data, error } = await sb.from('site_config').select('content').eq('key', 'about_us_text').maybeSingle();
  if (error) throw error;
  return data?.content || '';
}

export async function refreshAboutSeen() {
  try {
    const print = await fingerprint(await loadAboutText());
    const seen = localStorage.getItem(KEY);
    if (seen === null) { localStorage.setItem(KEY, print); set(false); return; }
    set(seen !== print);
  } catch (_) { /* Offline: leave the dot as it is. */ }
}

export async function markAboutSeen(text) {
  set(false);
  try { localStorage.setItem(KEY, await fingerprint(text)); } catch (_) {}
}
