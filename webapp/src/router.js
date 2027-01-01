import { useEffect, useState } from 'preact/hooks';

// Hash addresses (/web/#/post/<id>) work on static hosting without a server.
// Each page's code is a separate file, downloaded the first time it opens.
export const routes = [
  { re: /^\/$/, home: true },
  { re: /^\/post\/([\w-]+)$/, load: () => import('./pages/Post.jsx'), params: ['id'] },
  { re: /^\/user\/([\w-]+)$/, load: () => import('./pages/Profile.jsx'), params: ['id'] },
  { re: /^\/search(?:\/(.+))?$/, load: () => import('./pages/SearchPage.jsx'), params: ['q'] },
  { re: /^\/tag\/(.+)$/, load: () => import('./pages/TagPosts.jsx'), params: ['tag'] },
  { re: /^\/bookmarks$/, load: () => import('./pages/Bookmarks.jsx') },
  { re: /^\/notifications$/, load: () => import('./pages/Notifications.jsx') },
  { re: /^\/wallet$/, load: () => import('./pages/Wallet.jsx') },
  { re: /^\/write\/(daily|report)$/, load: () => import('./pages/Write.jsx'), params: ['type'] },
  { re: /^\/following$/, load: () => import('./pages/Following.jsx') },
  { re: /^\/following\/blocked$/, load: () => import('./pages/BlockList.jsx') },
  { re: /^\/account$/, load: () => import('./pages/Account.jsx') },
  { re: /^\/account\/email$/, load: () => import('./pages/ChangeEmail.jsx') },
  { re: /^\/account\/password$/, load: () => import('./pages/ChangePassword.jsx') },
  { re: /^\/account\/devices$/, load: () => import('./pages/LoginManagement.jsx') },
  { re: /^\/account\/bind$/, load: () => import('./pages/ThirdPartyBind.jsx') },
  { re: /^\/account\/delete$/, load: () => import('./pages/DeleteAccount.jsx') },
  { re: /^\/privacy$/, load: () => import('./pages/Privacy.jsx') },
  { re: /^\/language$/, load: () => import('./pages/Language.jsx') },
  { re: /^\/cloud$/, load: () => import('./pages/Cloud.jsx') },
  { re: /^\/cloud\/upgrade$/, load: () => import('./pages/CloudUpgrade.jsx') },
  { re: /^\/report\/([\w-]+)\/([\w-]+)$/, load: () => import('./pages/Report.jsx'), params: ['type', 'id'] },
  { re: /^\/post\/([\w-]+)\/append$/, load: () => import('./pages/Append.jsx'), params: ['postId'] },
  { re: /^\/dashboard(?:\/(earnings))?$/, load: () => import('./pages/Dashboard.jsx'), params: ['view'] },
  { re: /^\/drafts$/, load: () => import('./pages/Drafts.jsx') },
  { re: /^\/create\/publication$/, load: () => import('./pages/pub/Settings.jsx').then(m => ({ default: m.CreatePublication })) },
  { re: /^\/publication\/([\w-]+)$/, load: () => import('./pages/Publication.jsx'), params: ['id'] },
  { re: /^\/publication\/([\w-]+)\/(toc)$/, load: () => import('./pages/Publication.jsx'), params: ['id', 'view'] },
  { re: /^\/publication\/([\w-]+)\/chapter\/([\w-]+)$/, load: () => import('./pages/Publication.jsx'), params: ['id', 'chapter'] },
  { re: /^\/publication\/([\w-]+)\/chapter\/([\w-]+)\/edit$/, load: () => import('./pages/pub/ChapterEdit.jsx'), params: ['id', 'chapter'] },
  { re: /^\/publication\/([\w-]+)\/manage$/, load: () => import('./pages/pub/Manage.jsx'), params: ['id'] },
  { re: /^\/publication\/([\w-]+)\/settings$/, load: () => import('./pages/pub/Settings.jsx'), params: ['id'] },
  { re: /^\/publication\/([\w-]+)\/members$/, load: () => import('./pages/pub/Members.jsx'), params: ['id'] },
  { re: /^\/publication\/([\w-]+)\/blocks$/, load: () => import('./pages/pub/Blocks.jsx'), params: ['id'] },
  { re: /^\/publication\/([\w-]+)\/review$/, load: () => import('./pages/pub/Review.jsx'), params: ['id'] },
  { re: /^\/scan$/, load: () => import('./pages/Scan.jsx') },
  { re: /^\/about$/, load: () => import('./pages/About.jsx') },
  { re: /^\/shelf\/(novel|report_collection|gallery|forum)$/, load: () => import('./pages/Shelf.jsx').then(m => ({ default: m.ShelfCategory })), params: ['type'] },
  { re: /^\/message\/([\w-]+)$/, load: () => import('./pages/PrivateMessage.jsx'), params: ['sendId'] },
  { re: /^\/appeal\/([\w-]+)$/, load: () => import('./pages/ContentAppeal.jsx'), params: ['messageId'] },
  { re: /^\/removal\/([\w-]+)$/, load: () => import('./pages/RemovalList.jsx'), params: ['listId'] },
  { re: /^\/create\/group$/, load: () => import('./pages/GroupCreate.jsx') },
  { re: /^\/group\/([\w-]+)$/, load: () => import('./pages/GroupChat.jsx'), params: ['id'] },
  { re: /^\/group\/([\w-]+)\/info$/, load: () => import('./pages/GroupInfo.jsx'), params: ['id'] },
  { re: /^\/group\/([\w-]+)\/members$/, load: () => import('./pages/GroupMembers.jsx'), params: ['id'] },
  { re: /^\/group\/([\w-]+)\/manage$/, load: () => import('./pages/GroupManage.jsx'), params: ['id'] },
  { re: /^\/group\/([\w-]+)\/notices$/, load: () => import('./pages/GroupNotices.jsx'), params: ['id'] },
  { re: /^\/group\/([\w-]+)\/requests$/, load: () => import('./pages/GroupRequests.jsx'), params: ['id'] },
];

export const path = () => (location.hash.replace(/^#/, '') || '/').split('?')[0];
export const hashQuery = () => new URLSearchParams((location.hash.split('?')[1]) || '');
export const go = to => { location.hash = to; };

// Each entry of the history remembers how many pages of this site come before
// it, so closing a page never leaves the site (which would stop its uploads).
let depth = history.state?.depth ?? 0;
const mark = () => { history.replaceState({ ...history.state, depth }, ''); };
if (history.state?.depth === undefined) mark();
addEventListener('hashchange', () => {
  if (history.state?.depth === undefined) { depth += 1; mark(); } else depth = history.state.depth;
});
export const goBack = (otherwise = '/') => { if (depth > 0) history.back(); else location.replace(`#${otherwise}`); };

export function useRoute() {
  // The whole address: what follows the ? can change on its own.
  const [address, setAddress] = useState(location.hash);
  useEffect(() => {
    const on = () => setAddress(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const current = path();
  for (const r of routes) {
    const m = r.re.exec(current);
    if (m) return { route: r, params: Object.fromEntries((r.params || []).map((p, i) => [p, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined])), path: current, address };
  }
  return { route: routes[0], params: {}, path: '/', address };
}
