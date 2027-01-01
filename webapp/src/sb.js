import { createClient } from '@supabase/supabase-js';
import { sendWaiting, findLost } from './pendingUploads.js';

// The same project and key as the website's own pages, so signing in on
// auth.html signs in here too (same browser storage).
export const sb = createClient('https://api.shesayllc.com', 'sb_publishable_JsggCmnvB1Q50l5z2W11Uw_AfKLxCx7', { global: { fetch: sendWaiting } });

let current = null;
const listeners = new Set();
export const session = () => current;
export const uid = () => current?.user?.id || null;
export const onSession = fn => { listeners.add(fn); return () => listeners.delete(fn); };
// Resolves with the stored session (null when signed out).
export const ready = sb.auth.getSession().then(({ data }) => { current = data.session; return current; });
sb.auth.onAuthStateChange((event, s) => {
  current = s;
  listeners.forEach(fn => fn(current));
  if (event === 'SIGNED_OUT') location.replace(loginUrl());
});

// Sign-in stays on the website's own page; it comes back here.
export const loginUrl = (hash = 'login') =>
  `/auth.html?next=${encodeURIComponent(location.pathname + location.hash)}#${hash}`;

// CloudStorage.storedUploads: which of these pictures and share links the
// server has; the others were lost when their page closed.
export const lostUploadsKnown = () => findLost(async names => {
  const link = name => /^file\.html\?s=(.+)$/.exec(name)?.[1];
  const media = names.filter(name => !link(name)), tokens = names.map(link).filter(Boolean);
  const [files, shares] = await Promise.all([
    media.length ? sb.from('user_media').select('object_path').eq('owner_id', uid()).in('object_path', media) : { data: [] },
    tokens.length ? sb.from('cloud_shares').select('token').eq('owner_id', uid()).in('token', tokens) : { data: [] },
  ]);
  if (files.error || shares.error) throw files.error || shares.error;
  return new Set([
    ...files.data.map(r => r.object_path), ...shares.data.map(r => `file.html?s=${r.token}`),
    ...media.filter(name => !name.includes(uid())),
  ]);
});
