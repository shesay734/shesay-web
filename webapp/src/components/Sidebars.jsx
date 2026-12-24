import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid, onSession } from '../sb.js';
import { Avatar } from './Avatar.jsx';
import { Icon } from '../icons.jsx';
import { onAboutNew, refreshAboutSeen } from '../aboutSeen.js';

// The signed-in member's nickname and avatar, shared by the menus.
let me = null;
const meListeners = new Set();
export async function reloadMe() {
  const id = uid();
  if (!id) return;
  const { data } = await sb.from('profiles').select('id,nickname,avatar_url,role').eq('id', id).maybeSingle();
  me = data || { id };
  meListeners.forEach(fn => fn(me));
}
export function useMe() {
  const [value, setValue] = useState(me);
  useEffect(() => {
    meListeners.add(setValue);
    if (!me) reloadMe();
    const off = onSession(() => reloadMe());
    return () => { meListeners.delete(setValue); off(); };
  }, []);
  return value;
}

// Unread notifications: a dot beside Notifications.
function useUnread() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const id = uid();
      if (!id) return;
      const { count } = await sb.from('messages').select('id', { count: 'exact', head: true }).eq('recipient_id', id).eq('is_read', false);
      if (live) setN(count || 0);
    };
    load();
    const timer = setInterval(load, 60000);
    addEventListener('notifications-read', load);
    return () => { live = false; clearInterval(timer); removeEventListener('notifications-read', load); };
  }, []);
  return n;
}

const Item = ({ to, icon, label, path, dot, dotClass = '', onNavigate }) => (
  <a class={`nav-item${path === to ? ' on' : ''}`} href={`#${to}`} title={label} aria-current={path === to ? 'page' : undefined} onClick={onNavigate}>
    <span class="nav-icon"><Icon name={icon} size={24} />{dot && <i class={`nav-dot${dotClass}`} />}</span>
    <span class="nav-label">{label}</span>
  </a>
);

// Left column: brand, the member, the pages, the two write buttons. Wide
// screens show it open; mid widths as an icon rail; phones as a drawer.
export function LeftNav({ path, onNavigate }) {
  const profile = useMe();
  const unread = useUnread();
  const id = uid();
  const write = (to, cls, icon, label) => (
    <a class={`nav-write ${cls}${path === to ? ' on' : ''}`} href={`#${to}`} title={label} onClick={onNavigate}>
      <Icon name={icon} size={20} /><span class="nav-label">{label}</span>
    </a>
  );
  return (
    <nav class="nav nav-left">
      <a class="nav-brand" href="#/" onClick={onNavigate} aria-label="SheSay"><img src="/app-icon.png" alt="" /><span class="nav-label">SheSay</span></a>
      <a class={`nav-me${path === `/user/${id}` ? ' on' : ''}`} href={`#/user/${id}`} title={profile?.nickname || ''} onClick={onNavigate}>
        <Avatar url={profile?.avatar_url} size={44} />
        <strong class="nav-label">{profile?.nickname || ''}</strong>
      </a>
      <div class="nav-items">
        <Item to={`/user/${id}`} icon="person" label={t('home')} path={path} onNavigate={onNavigate} />
        <Item to="/bookmarks" icon="bookmarkBorder" label={t('tracking')} path={path} onNavigate={onNavigate} />
        <Item to="/notifications" icon="notifications" label={t('notificationTitle')} path={path} dot={unread > 0} onNavigate={onNavigate} />
        <Item to="/search" icon="search" label={t('search')} path={path} onNavigate={onNavigate} />
        <Item to="/cloud" icon="cloudOutlined" label={t('cloudStorage')} path={path} onNavigate={onNavigate} />
      </div>
      <div class="nav-writes">
        {write('/write/daily', 'primary', 'editOutlined', t('writeDaily'))}
        {write('/write/report', 'secondary', 'article', t('writeReport'))}
      </div>
    </nav>
  );
}

// Right column: the settings pages, listed like the left column, then a
// button to the website's app download page.
export function RightNav({ path, onNavigate }) {
  // Settings' About Us carries a purple dot while its text changed since this
  // browser last showed it (about_us_seen.dart).
  const [aboutNew, setAboutNew] = useState(false);
  useEffect(() => { const off = onAboutNew(setAboutNew); refreshAboutSeen(); return off; }, []);
  return (
    <nav class="nav-right">
      <Item to="/following" icon="people" label={t('socialFollow')} path={path} onNavigate={onNavigate} />
      <Item to="/account" icon="account" label={t('accountManagement')} path={path} onNavigate={onNavigate} />
      <Item to="/privacy" icon="lock" label={t('privacySettings')} path={path} onNavigate={onNavigate} />
      <Item to="/language" icon="translate" label={t('language')} path={path} onNavigate={onNavigate} />
      <Item to="/wallet" icon="wallet" label={t('walletLabel')} path={path} onNavigate={onNavigate} />
      <Item to="/scan" icon="qrScanner" label={t('scan')} path={path} onNavigate={onNavigate} />
      <Item to="/about" icon="info" label={t('about')} path={path} dot={aboutNew} dotClass=" purple" onNavigate={onNavigate} />
      <a class="nav-download" href="/app.html#downloads" title={t('webDownloadApp')}>
        <Icon name="download" size={20} /><span>{t('webDownloadApp')}</span>
      </a>
    </nav>
  );
}

// l10n: teaRoom feed newsstand
const TABS = [
  { key: 'groups', label: 'teaRoom' },
  { key: 'flow', label: 'feed' },
  { key: 'shelf', label: 'newsstand' },
];

// The middle column's header: Group Chats / Flow / Publications as equal
// tabs. On phones and tablets the menus open from the buttons at each end.
export function TopBar({ tab, onTab, onLeft, onRight }) {
  const profile = useMe();
  return (
    <header class="topbar">
      <button class="topbar-btn left" onClick={onLeft} aria-label={t('home')}><Avatar url={profile?.avatar_url} size={32} /></button>
      <div class="topbar-tabs" role="tablist">
        {TABS.map(x => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} class={`home-tab${tab === x.key ? ' on' : ''}`} onClick={() => onTab(x.key)}>
            <span>{t(x.label)}</span>
          </button>
        ))}
      </div>
      <button class="topbar-btn right" onClick={onRight} aria-label={t('settings')}><svg class="menu-lines" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M3 6h16M3 11h16M3 16h16" /></svg></button>
    </header>
  );
}
