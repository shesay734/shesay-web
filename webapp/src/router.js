import { useEffect, useState } from 'preact/hooks';

// Hash addresses (/web/#/post/<id>) work on static hosting without a server.
// Each page's code is a separate file, downloaded the first time it opens.
export const routes = [
  { re: /^\/$/, home: true },
  { re: /^\/post\/([\w-]+)$/, load: () => import('./pages/Post.jsx'), params: ['id'] },
  { re: /^\/user\/([\w-]+)$/, load: () => import('./pages/Profile.jsx'), params: ['id'] },
  { re: /^\/search(?:\/(.+))?$/, load: () => import('./pages/SearchPage.jsx'), params: ['q'] },
  { re: /^\/bookmarks$/, load: () => import('./pages/Bookmarks.jsx') },
  { re: /^\/notifications$/, load: () => import('./pages/Notifications.jsx') },
  { re: /^\/wallet$/, load: () => import('./pages/Wallet.jsx') },
  { re: /^\/write\/(daily|report)$/, load: () => import('./pages/Write.jsx'), params: ['type'] },
  { re: /^\/following$/, load: () => import('./pages/Following.jsx') },
  { re: /^\/account$/, load: () => import('./pages/Account.jsx') },
  { re: /^\/account\/email$/, load: () => import('./pages/ChangeEmail.jsx') },
  { re: /^\/account\/password$/, load: () => import('./pages/ChangePassword.jsx') },
  { re: /^\/account\/devices$/, load: () => import('./pages/LoginManagement.jsx') },
  { re: /^\/privacy$/, load: () => import('./pages/Privacy.jsx') },
  { re: /^\/language$/, load: () => import('./pages/Language.jsx') },
  { re: /^\/cloud$/, load: () => import('./pages/Cloud.jsx') },
];

export const path = () => (location.hash.replace(/^#/, '') || '/').split('?')[0];
export const hashQuery = () => new URLSearchParams((location.hash.split('?')[1]) || '');
export const go = to => { location.hash = to; };

export function useRoute() {
  const [current, setCurrent] = useState(path());
  useEffect(() => {
    const on = () => setCurrent(path());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  for (const r of routes) {
    const m = r.re.exec(current);
    if (m) return { route: r, params: Object.fromEntries((r.params || []).map((p, i) => [p, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined])), path: current };
  }
  return { route: routes[0], params: {}, path: '/' };
}
