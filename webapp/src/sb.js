import { createClient } from '@supabase/supabase-js';

// The same project and key as the website's own pages, so signing in on
// auth.html signs in here too (same browser storage).
export const sb = createClient('https://api.shesayllc.com', 'sb_publishable_JsggCmnvB1Q50l5z2W11Uw_AfKLxCx7');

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
