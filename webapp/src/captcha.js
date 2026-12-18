import { t } from './i18n.js';

// The app's human check (hcaptcha_service): Cloudflare Turnstile in a bottom
// pop-up. Resolves with the token, or null when the pop-up is closed.
const SITE_KEY = '0x4AAAAAAFiIwYxQwNiepNxZ';
let loading = null;
const loadTurnstile = () => loading ??= new Promise((resolve, reject) => {
  if (window.turnstile) { resolve(window.turnstile); return; }
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = () => resolve(window.turnstile);
  s.onerror = () => { loading = null; reject(new Error('turnstile')); };
  document.head.append(s);
});

export function humanCheck() {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    backdrop.innerHTML = '<div class="sheet captcha-sheet" role="dialog" aria-modal="true"><h3 class="sheet-title captcha-title"></h3><div class="captcha-box"><span class="spinner"></span></div></div>';
    backdrop.querySelector('.captcha-title').textContent = t('areYouHuman');
    const box = backdrop.querySelector('.captcha-box');
    let widget = null, done = false;
    const finish = token => {
      if (done) return;
      done = true;
      try { if (widget !== null) window.turnstile.remove(widget); } catch (_) {}
      backdrop.remove();
      resolve(token);
    };
    backdrop.addEventListener('click', e => { if (e.target === backdrop) finish(null); });
    document.body.append(backdrop);
    loadTurnstile().then(turnstile => {
      if (done) return;
      box.innerHTML = '';
      const holder = document.createElement('div');
      box.append(holder);
      widget = turnstile.render(holder, {
        sitekey: SITE_KEY,
        theme: 'light',
        callback: token => {
          box.textContent = t('verifying');
          setTimeout(() => finish(token), 300);
        },
      });
    }).catch(() => finish(null));
  });
}
