import { useEffect, useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { Icon } from '../icons.jsx';

// login_management_page.dart: the places this account is signed in, each
// other one with Log out, and Log out of other devices.
// login_sessions.dart describeUserAgent: browser and system from the agent.
function describeUserAgent(ua) {
  if (ua.startsWith('Dart/')) return 'SheSay app';
  const browser = ua.includes('Edg/') ? 'Edge' : ua.includes('Firefox/') ? 'Firefox' : ua.includes('Chrome/') ? 'Chrome' : ua.includes('Safari/') ? 'Safari' : '';
  const system = ua.includes('Windows') ? 'Windows' : ua.includes('Android') ? 'Android'
    : ua.includes('iPhone') || ua.includes('iPad') ? 'iOS' : ua.includes('Mac OS X') ? 'macOS' : ua.includes('Linux') ? 'Linux' : '';
  if (browser && system) return `${browser} · ${system}`;
  if (browser || system) return `${browser}${system}`;
  return 'Unknown device';
}
const label = s => s.device_name || describeUserAgent(s.user_agent || '');
const isPhone = s => s.platform === 'android' || s.platform === 'ios' || (s.user_agent || '').startsWith('Dart/');
const lastActive = at => {
  if (!at) return '';
  const d = new Date(at);
  const time = `${d.toLocaleDateString(lang, { year: 'numeric', month: 'numeric', day: 'numeric' })} ${d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' })}`;
  return t('lastActiveAt', { time });
};

export default function LoginManagement() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(() => new Set());
  const [busyAll, setBusyAll] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await sb.rpc('list_my_sessions');
    if (error) setFailed(true); else { setSessions(data || []); setFailed(false); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const logOut = async s => {
    if (busy.has(s.id)) return;
    setBusy(b => new Set(b).add(s.id));
    const { data, error } = await sb.rpc('revoke_my_session', { p_session_id: s.id });
    if (error || data !== true) toast(t('opFailed'));
    else { setSessions(list => list.filter(x => x.id !== s.id)); toast(t('deviceLoggedOut')); }
    setBusy(b => { const n = new Set(b); n.delete(s.id); return n; });
  };
  const logOutOthers = async () => {
    if (busyAll) return;
    setBusyAll(true);
    const { error } = await sb.auth.signOut({ scope: 'others' });
    if (error) toast(t('opFailed'));
    else { setSessions(list => list.filter(x => x.is_current)); toast(t('deviceLoggedOut')); }
    setBusyAll(false);
  };

  const hasOthers = sessions.some(s => !s.is_current);
  return (
    <div class="settings-page">
      <h1 class="page-title">{t('loginManagement')}</h1>
      {loading && <div class="page-loading small"><span class="spinner" /></div>}
      {failed && !loading && (
        <div class="load-failed"><p>{t('loadFailed')}</p><button class="pill-btn black" onClick={load}>{t('retryAction')}</button></div>
      )}
      {!loading && !failed && <>
        {sessions.map(s => (
          <div class="device-row" key={s.id}>
            <Icon name={isPhone(s) ? 'smartphone' : 'laptop'} size={24} color="rgba(0,0,0,.87)" />
            <div class="device-text">
              <div class="device-name">{label(s)}</div>
              <div class="device-sub">{[s.is_current ? t('thisDevice') : '', lastActive(s.last_active_at), s.location || ''].filter(Boolean).join(' · ')}</div>
            </div>
            {!s.is_current && <button class="pill-btn outline small" disabled={busy.has(s.id) || busyAll} onClick={() => logOut(s)}>{t('logOutDevice')}</button>}
          </div>
        ))}
        {!hasOthers
          ? <p class="empty small">{t('noOtherDevices')}</p>
          : <div class="form-actions end"><button class="pill-btn black" disabled={busyAll || busy.size > 0} onClick={logOutOthers}>{t('logOutOtherDevices')}</button></div>}
      </>}
    </div>
  );
}
