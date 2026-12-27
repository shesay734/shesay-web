import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { session, onSession } from '../sb.js';
import { createFeed } from '../feed.js';
import { loadVerdicts } from '../media.js';
import { listImageUrls } from '../format.js';
import { PostCard } from '../components/PostCard.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { ToggleTile } from '../components/Toggle.jsx';
import { Icon } from '../icons.jsx';

// Feed snapshot (feed_grid_view.dart): the first page saved last time shows
// at once and is replaced when the fresh page arrives. Default feed only.
const snapKey = () => `feed_snapshot_v1_${session()?.user?.id || 'guest'}`;
const readSnap = () => { try { return JSON.parse(localStorage.getItem(snapKey()) || 'null'); } catch (_) { return null; } };
const saveSnap = posts => { try { localStorage.setItem(snapKey(), JSON.stringify(posts.slice(0, 12))); } catch (_) {} };

function FlowList({ filters, search, tag, header }) {
  const [items, setItems] = useState([]);
  const snapshot = useRef(false);
  const plain = !search && !tag && !filters.unfinished && !filters.completed && !filters.recentWeek;
  const [state, setState] = useState('loading'); // loading | idle | done | failed
  const feed = useRef(null);
  const busy = useRef(false);
  const sentinel = useRef(null);

  const more = async () => {
    if (busy.current || !feed.current) return;
    busy.current = true;
    const f = feed.current;
    try {
      const page = await f.next();
      if (feed.current !== f) return;
      loadVerdicts(page.posts.flatMap(p => listImageUrls(p)));
      if (plain && page.posts.length && (snapshot.current || !f.started)) saveSnap(page.posts);
      f.started = true;
      setItems(list => {
        if (snapshot.current) { snapshot.current = false; list = []; }
        const ids = new Set(list.filter(i => i.post).map(i => i.post.id));
        const added = page.posts.filter(p => !ids.has(p.id)).map(p => ({ post: p, all: page.all }));
        const hasAllHeader = list.some(i => i.allHeader);
        if (page.all && f.recommends && !hasAllHeader && (list.length || added.length)) {
          return [...list, { allHeader: true, empty: !list.length }, ...added];
        }
        return [...list, ...added];
      });
      setState(page.done ? 'done' : 'idle');
    } catch (_) {
      setState('failed');
    } finally {
      busy.current = false;
    }
  };

  useEffect(() => {
    const reset = () => {
      feed.current = createFeed({ filters, search, tag });
      const snap = plain ? readSnap() : null;
      snapshot.current = !!(snap && snap.length);
      if (snapshot.current) loadVerdicts(snap.flatMap(p => listImageUrls(p)));
      setItems(snapshot.current ? snap.map(p => ({ post: p, all: true })) : []);
      setState(snapshot.current ? 'idle' : 'loading');
      busy.current = false;
      more();
    };
    reset();
    let last = session()?.user?.id;
    return onSession(s => { if ((s?.user?.id) !== last) { last = s?.user?.id; reset(); } });
  }, [JSON.stringify(filters), search, tag]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting && state === 'idle') more(); }, { rootMargin: '300px' });
    io.observe(node);
    return () => io.disconnect();
  }, [state, items.length]);

  // Seen posts are left out of the next recommendations (feed exposure).
  useEffect(() => {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting && e.target.dataset.id && e.target.dataset.rec === '1') feed.current?.markVisible(e.target.dataset.id);
    }), { threshold: 0.5 });
    document.querySelectorAll('.feed-row[data-id]').forEach(n => io.observe(n));
    return () => io.disconnect();
  }, [items]);

  if (state === 'loading' && !items.length) return <div class="page-loading"><span class="spinner" /></div>;
  if (!items.length) return <>{header}<p class="empty">{state === 'failed' ? t('loadFailed') : search ? t('noSearchResult') : t('noContent')}</p></>;
  return (
    <div class="feed">
      {header}
      {items.map((item, i) => item.allHeader
        ? <div key="all" class="feed-all">{!item.empty && <p class="empty-inline">{t('noMoreNewContent')}</p>}<strong>{t('feedAll')}</strong></div>
        : <div key={item.post.id} class={`feed-row${items[i + 1]?.allHeader || i === items.length - 1 ? ' last' : ''}`} data-id={item.post.id} data-rec={item.all ? '0' : '1'}><PostCard post={item.post} latestTime /></div>)}
      <div ref={sentinel} class="feed-end">
        {state === 'idle' && <span class="spinner small" />}
        {state === 'failed' && <button class="link" onClick={() => { setState('idle'); more(); }}>{t('loadFailed')}</button>}
      </div>
    </div>
  );
}

// main_app_shell.dart _showFeedFilterSheet: Unfinished / Completed (one or
// the other) and Last week, chosen in a sheet; the chosen ones show as chips
// that each clear their filter.
function FilterSheet({ value, onClose, onApply }) {
  const [v, setV] = useState(value);
  return (
    <Sheet title={t('filter')} onClose={onClose} onConfirm={() => onApply(v)}>
      <div class="filter-options">
        <ToggleTile label={t('unfinished')} on={!!v.unfinished} onChange={on => setV({ ...v, unfinished: on, completed: on ? false : v.completed })} />
        <ToggleTile label={t('finished')} on={!!v.completed} onChange={on => setV({ ...v, completed: on, unfinished: on ? false : v.unfinished })} />
        <ToggleTile label={t('recentWeek')} on={!!v.recentWeek} onChange={on => setV({ ...v, recentWeek: on })} />
      </div>
    </Sheet>
  );
}

const NO_FILTERS = {};
// A tab keeps its list once opened, like the app's tab view.
export default function Home({ tab }) {
  const [seen, setSeen] = useState({ [tab]: true });
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  useEffect(() => { setSeen(s => (s[tab] ? s : { ...s, [tab]: true })); }, [tab]);
  const chips = [['unfinished', 'unfinished'], ['completed', 'finished'], ['recentWeek', 'recentWeek']].filter(([k]) => filters[k]);
  const apply = v => { setFiltering(false); setFilters(v.unfinished || v.completed || v.recentWeek ? v : NO_FILTERS); scrollTo(0, 0); };
  return (
    <div class="home">
      {seen.flow && <div hidden={tab !== 'flow'}><FlowList filters={filters} /></div>}
      {tab === 'flow' && chips.length > 0 && (
        <div class="filter-chips">{chips.map(([k, label]) => (
          <span key={k} class="filter-chip">{t(label)}<button aria-label={t('remove')} onClick={() => apply({ ...filters, [k]: false })}><Icon name="close" size={15} color="#000" /></button></span>
        ))}</div>
      )}
      {tab === 'flow' && <FabBar primary={[{ label: t('filter'), onClick: () => setFiltering(true) }]} />}
      {filtering && <FilterSheet value={filters} onClose={() => setFiltering(false)} onApply={apply} />}
      {seen.groups && <div hidden={tab !== 'groups'}><TabLoader load={() => import('./Groups.jsx')} /></div>}
      {seen.shelf && <div hidden={tab !== 'shelf'}><TabLoader load={() => import('./Shelf.jsx')} /></div>}
    </div>
  );
}

function TabLoader({ load }) {
  const [C, setC] = useState(null);
  useEffect(() => { let live = true; load().then(m => live && setC(() => m.default)).catch(() => { const k = 'web-reloaded-at'; if (Date.now() - Number(sessionStorage.getItem(k) || 0) > 30000) { sessionStorage.setItem(k, String(Date.now())); location.reload(); } }); return () => { live = false; }; }, []);
  return C ? <C /> : <div class="page-loading"><span class="spinner" /></div>;
}

export { FlowList };
