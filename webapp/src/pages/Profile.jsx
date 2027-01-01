import { useEffect, useRef, useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { sb, session, loginUrl } from '../sb.js';
import { Avatar } from '../components/Avatar.jsx';
import { PostCard } from '../components/PostCard.jsx';
import { Icon } from '../icons.jsx';
import { loadVerdicts, currentUrl, mediaView } from '../media.js';
import { FabBar } from '../components/FabBar.jsx';
import { profileAccent } from '../accent.js';
import { listImageUrls } from '../format.js';
import { readList } from '../translate.js';
import { toast } from '../ui.js';
import { ActionSheet } from '../components/ActionSheet.jsx';
import { ask } from '../components/dialogs.jsx';
import { confirmAndDelistPost } from '../postActions.js';

// l10n: report daily publication
const TABS = [['report', 'report'], ['daily', 'daily'], ['publication', 'publication']];
const PAGE = 12;

// author_profile_page.dart: header, then Report / Daily / Publication, each
// a page at a time from get_author_profile_page.
export default function Profile({ id }) {
  const [header, setHeader] = useState(null);
  const [tab, setTab] = useState('report');
  const [lists, setLists] = useState({});
  const [failed, setFailed] = useState(false);
  const [following, setFollowing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [relBusy, setRelBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // The background picture and its colour (item 358's Profile color, or the
  // colour read from the picture), shown together once both are ready, as
  // in the app; null = no background.
  const [bg, setBg] = useState(null);
  const [menu, setMenu] = useState(null); // long-pressed post of mine
  const loading = useRef({});
  const sentinel = useRef(null);
  const uid = session()?.user?.id || null;

  async function load(type, first = false) {
    const cur = lists[type] || { rows: [], offset: 0, more: true };
    if (loading.current[type] || (!cur.more && !first)) return;
    loading.current[type] = true;
    const { data, error } = await readList('get_author_profile_page', {
      target_author_id: id, p_post_type: type, p_offset: first ? 0 : cur.offset, p_limit: PAGE,
      p_locale: lang, p_include_header: first && !header,
    });
    loading.current[type] = false;
    if (error || !data) { if (!header) setFailed(true); setLists(l => ({ ...l, [type]: { ...cur, more: false, failed: true } })); return; }
    if (data.profile && !header) { setHeader(data); setFollowing(data.is_following === true); setBlocked(data.is_blocked === true); }
    const rows = [];
    for (const item of data.posts || []) {
      const row = item?.row;
      if (!row) continue;
      if (type === 'publication' && row.status && row.status !== 'listed') continue;
      if (type !== 'publication' && (row.publication_id || row.parent_content_type === 'publication')) continue;
      rows.push({ ...row, __profile_pinned: item.is_pinned === true, __is_liked: !!uid && item.is_liked === true, __is_tracked: !!uid && item.is_tracked === true });
    }
    loadVerdicts(rows.flatMap(listImageUrls));
    setLists(l => {
      const prev = first ? [] : (l[type]?.rows || []);
      return { ...l, [type]: { rows: [...prev, ...rows], offset: (first ? 0 : cur.offset) + (data.candidate_count || rows.length), more: data.has_more === true } };
    });
  }

  useEffect(() => { setHeader(null); setLists({}); load('report', true); }, [id]);
  useEffect(() => {
    setBg(null);
    const raw = header?.profile?.background_image_url;
    if (!raw || !raw.trim()) return;
    const url = currentUrl(raw.trim());
    let live = true;
    (async () => {
      await loadVerdicts([url]);
      // Not visible to this reader (e.g. still in review): no background.
      if (!live || mediaView(url) === 'hidden') return;
      const accent = await profileAccent(url, header.profile.profile_color);
      if (live && accent) setBg({ url, ...accent });
    })();
    return () => { live = false; };
  }, [header]);
  useEffect(() => { if (header && !lists[tab]) load(tab, true); }, [tab, header]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const io = new IntersectionObserver(es => es[0].isIntersecting && load(tab), { rootMargin: '300px' });
    io.observe(node);
    return () => io.disconnect();
  }, [tab, lists[tab]?.rows.length]);

  async function follow() {
    if (!uid) { location.href = loginUrl(); return; }
    const was = following;
    setFollowing(!was);
    const q = sb.from('follows');
    const { error } = was ? await q.delete().eq('follower_id', uid).eq('author_id', id) : await q.insert({ follower_id: uid, author_id: id });
    if (error && error.code !== '23505') setFollowing(was);
  }

  // author_profile_page.dart _toggleBlock: blocking also ends following.
  async function toggleBlock() {
    if (!uid) { location.href = loginUrl(); return; }
    if (relBusy) return;
    setRelBusy(true);
    const q = sb.from('blocks');
    const { error } = blocked
      ? await q.delete().eq('user_id', uid).eq('blocked_author_id', id)
      : await q.insert({ user_id: uid, blocked_author_id: id });
    setRelBusy(false);
    if (error && error.code !== '23505') { toast(t('opFailed')); return; }
    if (!blocked && following) {
      setFollowing(false);
      setHeader(h => ({ ...h, follower_count: Math.max(0, (h.follower_count || 0) - 1) }));
    }
    setBlocked(!blocked);
  }

  // author_profile_page.dart _showOwnPostMenu: pin, delist or permanently
  // delete one of my own posts.
  const act = async (fn, params, failedText, doneText) => {
    const { error } = await sb.rpc(fn, params);
    if (error) { toast(t(failedText)); return; }
    if (doneText) toast(t(doneText));
    await load(tab, true);
  };
  // l10n: opFailed pinFailed deleteFailed deleted
  const pin = row => act('set_profile_post_pinned', { target_post_id: row.id, should_pin: !row.__profile_pinned }, row.__profile_pinned ? 'opFailed' : 'pinFailed');
  const delist = async row => {
    if (!(await confirmAndDelistPost(row))) return;
    toast(t('unpublishedToDrafts'));
    await load(tab, true);
  };
  const remove = async row => {
    if (await ask({ title: t('permanentlyDelete'), message: t('irreversible'), confirmLabel: t('delete'), danger: true })) await act('delete_own_post', { target_post_id: row.id }, 'deleteFailed', 'deleted');
  };

  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!header) return <div class="page-loading"><span class="spinner" /></div>;
  const p = header.profile || {};
  const list = lists[tab];
  return (
    <div class="profile-page">
      <header class={`profile-head${bg ? ' has-bg' : ''}${bg?.dark ? ' dark' : ''}`}>
        {bg && <img class="profile-bg" src={bg.url} alt="" crossOrigin="anonymous" />}
        {bg?.color && <span class="profile-bg-fade" style={{ background: `linear-gradient(to top, ${bg.color}, ${bg.color}00)` }} />}
        <Avatar url={p.avatar_url} size={84} border />
        <div class="profile-who">
          <div class="profile-name">
            {p.nickname || t('anonymousAuthor')}
            <button class="icon-btn" aria-label="Copy" onClick={() => { navigator.clipboard?.writeText(p.nickname || ''); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              <Icon name={copied ? 'check' : 'copy'} size={17} color={bg?.dark ? 'rgba(255,255,255,.7)' : '#757575'} />
            </button>
          </div>
          <div class="profile-followers">{t('followerCount', { count: header.follower_count || 0 })}</div>
        </div>
        {id !== uid && !blocked && <button class={`follow-btn${following ? ' on' : ''}`} onClick={follow}>{following ? t('followed') : t('follow')}</button>}
      </header>
      <p class={`profile-bio${bg ? ' has-bg' : ''}${bg?.dark ? ' dark' : ''}`} style={bg ? { background: bg.color || '#fff' } : null}>{p.bio || t('authorNoBio')}</p>
      <nav class="tabs">
        {TABS.map(([k, label]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(label)}</button>)}
      </nav>
      {!list && <div class="page-loading"><span class="spinner" /></div>}
      {list && list.rows.length === 0 && <p class="empty profile-empty">{list.failed ? t('loadFailed') : t('noContent')}</p>}
      {list && list.rows.map((row, i) => (
        <div class={`feed-row${i === list.rows.length - 1 ? ' last' : ''}`} key={row.id}>
          {tab === 'publication' ? <PublicationRow row={row} /> : <PostCard post={{ ...row, author_nickname: p.nickname, author_avatar_url: p.avatar_url, author_role: p.role }} pinned={row.__profile_pinned} onMenu={id === uid ? () => setMenu(row) : undefined} />}
        </div>
      ))}
      <div ref={sentinel} class="feed-end">{list?.more && <span class="spinner small" />}</div>
      {menu && <ActionSheet onClose={() => setMenu(null)} options={[
        { label: t(menu.__profile_pinned ? 'unpinAction' : 'pinAction'), onClick: () => pin(menu) },
        { label: t('unpublish'), onClick: () => delist(menu) },
        { label: t('permanentlyDelete'), onClick: () => remove(menu) },
      ]} />}
      {id === uid ? (
        <FabBar primary={[{ label: t('authorDashboard'), href: '#/dashboard' }, { label: t('drafts'), href: '#/drafts' }]} />
      ) : (
        <FabBar primary={[{ label: blocked ? t('unblock') : t('block'), onClick: toggleBlock, disabled: relBusy }]} />
      )}
    </div>
  );
}

// A publication opens its reader.
function PublicationRow({ row }) {
  const cover = row.cover_image_url && !row.cover_image_deleted ? currentUrl(row.cover_image_url) : null;
  return (
    <a class="pub-row" href={`#/publication/${encodeURIComponent(row.id)}?type=${row.publication_type || ''}`}>
      {cover ? <img src={cover} alt="" loading="lazy" /> : <span class="pub-cover-empty" />}
      <span class="pub-info"><strong>{row.title || t('noTitle')}</strong>{row.summary && <span>{row.summary}</span>}</span>
    </a>
  );
}
