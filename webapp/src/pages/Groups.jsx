import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session, onSession, loginUrl } from '../sb.js';
import { Icon } from '../icons.jsx';
import { currentUrl } from '../media.js';

// tea_rooms_page.dart: Joined groups, then All groups (get_tea_rooms_home,
// members only — signed-out visitors are asked to sign in).
function Room({ room }) {
  return (
    <a class="room-row" href={`/tea-room.html?id=${encodeURIComponent(room.id)}`}>
      <span class="room-avatar">{room.avatar_url ? <img src={currentUrl(room.avatar_url)} alt="" loading="lazy" /> : <Icon name="cafeOutline" size={30} color="#000" />}</span>
      <span class="room-name">{room.name || t('groupFallbackName')}</span>
      {typeof room.member_count === 'number' && <span class="room-count"><Icon name="person" size={16} color="#757575" />{room.member_count}</span>}
    </a>
  );
}

export default function Groups() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(!!session());
  useEffect(() => onSession(s => setSignedIn(!!s)), []);
  useEffect(() => {
    if (!signedIn) return;
    sb.rpc('get_tea_rooms_home').then(({ data, error }) => (error ? setFailed(true) : setData(data || {})));
  }, [signedIn]);
  if (!signedIn) return <div class="signin-prompt"><a class="pill-btn" href={loginUrl()}>{t('login')}</a></div>;
  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;
  const joined = data.joined || [], all = data.all || [];
  if (!joined.length && !all.length) return <p class="empty">{t('noContent')}</p>;
  return (
    <div class="groups">
      {joined.length > 0 && <><h3 class="section-title">{t('joinedRooms')}</h3>{joined.map(r => <Room key={r.id} room={r} />)}</>}
      {all.length > 0 && <><h3 class="section-title">{t('allRooms')}</h3>{all.map(r => <Room key={r.id} room={r} />)}</>}
    </div>
  );
}
