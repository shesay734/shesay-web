import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { loadLanguage } from './i18n.js';
import { useRoute } from './router.js';
import { ready, loginUrl, sb } from './sb.js';
import Home from './pages/Home.jsx';
import { LeftNav, RightNav, TopBar } from './components/Sidebars.jsx';
import './styles.css';

// Home (the three tabs) stays mounted and keeps its scroll position; the
// pages of the side menus open in the middle column and load on demand.
const cache = new Map();

// A page file from an older version is gone after a new version goes live:
// load the new version once instead of failing.
export function reloadOnce() {
  const key = 'web-reloaded-at';
  const last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last > 30000) { sessionStorage.setItem(key, String(Date.now())); location.reload(); }
}
function Page({ route, params, address }) {
  const [, loaded] = useState(null);
  useEffect(() => {
    let live = true;
    if (cache.get(route)) return;
    route.load().then(m => { cache.set(route, m.default); if (live) loaded(route); }).catch(reloadOnce);
    return () => { live = false; };
  }, [route]);
  // Read by route, so a page never runs with the next page's parameters.
  const C = cache.get(route);
  return C ? <C key={address} {...params} /> : <div class="page-loading"><span class="spinner" /></div>;
}

let homeScroll = 0;
function App() {
  const { route, params, path, address } = useRoute();
  const atHome = !!route.home;
  const [tab, setTab] = useState('flow');
  const [drawer, setDrawer] = useState(null); // 'left' | 'right' | null (phones)
  useEffect(() => {
    setDrawer(null);
    if (atHome) { document.title = 'SheSay'; requestAnimationFrame(() => scrollTo(0, homeScroll)); }
    else scrollTo(0, 0);
  }, [path]);
  useEffect(() => {
    const on = () => { if (!document.querySelector('.home-layer[hidden]')) homeScroll = scrollY; };
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    document.body.classList.toggle('drawer-open', !!drawer);
    if (!drawer) return;
    const onKey = e => { if (e.key === 'Escape') setDrawer(null); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [drawer]);
  const close = () => setDrawer(null);
  // A drawer follows the finger back to its edge: a short swipe closes it.
  const swipe = side => {
    let x0 = null;
    return {
      onTouchStart: e => { x0 = e.touches[0].clientX; },
      onTouchEnd: e => {
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0;
        x0 = null;
        if ((side === 'left' && dx < -50) || (side === 'right' && dx > 50)) close();
      },
    };
  };
  return (
    <div class="shell">
      <aside class={`side side-left${drawer === 'left' ? ' open' : ''}`} {...swipe('left')}><LeftNav path={path} onNavigate={close} /></aside>
      <div class="center">
        <TopBar tab={atHome ? tab : null} onTab={k => { setTab(k); homeScroll = 0; if (atHome) scrollTo(0, 0); else location.hash = '/'; }}
          onLeft={() => setDrawer('left')} onRight={() => setDrawer('right')} />
        <div class="home-layer" hidden={!atHome}><Home tab={tab} /></div>
        {!atHome && <main class="page"><Page route={route} params={params} address={address} /></main>}
      </div>
      <aside class={`side side-right${drawer === 'right' ? ' open' : ''}`} {...swipe('right')}><RightNav path={path} onNavigate={close} /></aside>
      <div class={`drawer-backdrop${drawer ? ' show' : ''}`} onClick={close} aria-hidden="true" />
    </div>
  );
}

// Viewing posts on the web needs an account: visitors sign in first
// (shared post links keep using the website's own post page).
Promise.all([loadLanguage(), ready]).then(([, s]) => {
  // Local layout check only (removed from the built site).
  const devPreview = import.meta.env.DEV && new URLSearchParams(location.search).has('nologin');
  if ((!s || s.user?.is_anonymous) && !devPreview) { location.replace(loginUrl()); return; }
  const root = document.getElementById('app');
  const start = () => render(<App />, root);
  if (!s) { start(); return; }
  // main_app_shell.dart _checkPendingDeletion: an account whose deletion is
  // pending opens on Cancel Account Deletion instead.
  sb.rpc('get_my_account_deletion').then(({ data }) => {
    if (!data || typeof data !== 'object') { start(); return; }
    import('./pages/CancelDeletion.jsx').then(({ default: CancelDeletion }) =>
      render(<CancelDeletion deletion={data} onRestored={() => { render(null, root); start(); }} />, root)).catch(start);
  }, start);
});
