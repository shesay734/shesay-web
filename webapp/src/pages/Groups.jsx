import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session, onSession, loginUrl } from '../sb.js';
import { Icon } from '../icons.jsx';
import { toast } from '../ui.js';
import { RoomAvatar } from '../components/RoomAvatar.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { groupFeatureRestriction } from '../groups.js';
import { currentUrl } from '../media.js';
import { loadHomeSections, sectionsAbove } from '../homeSections.js';

// tea_rooms_page.dart: Recommended, Joined groups, then All groups
// (get_tea_rooms_home, members only — signed-out visitors are asked to sign
// in), with SheAdmin's custom sections above the section they name.
// openTeaRoom: members go to the group's chat, everyone else to its main page.
function Room({ room, joined }) {
  const id = encodeURIComponent(room.id);
  return (
    <a class="room-row" href={joined ? `#/group/${id}` : `#/group/${id}/info`}>
      <RoomAvatar room={room} size={46} />
      <span class="room-name">{room.name || t('groupFallbackName')}</span>
      {typeof room.member_count === 'number' && <span class="room-count"><Icon name="person" size={16} color="#757575" />{room.member_count}</span>}
    </a>
  );
}

const roomHref = (room, joined) => (joined ? `#/group/${encodeURIComponent(room.id)}` : `#/group/${encodeURIComponent(room.id)}/info`);

// _RoomStrip: square picture cards with the name, scrolling sideways.
function RoomStrip({ rooms, joinedIds }) {
  return (
    <div class="room-strip">{rooms.map(r => (
      <a key={r.id} class="room-card" href={roomHref(r, joinedIds.has(String(r.id)))}>
        <span class="room-card-img">{r.avatar_url ? <img src={currentUrl(r.avatar_url)} alt="" loading="lazy" /> : <Icon name="cafeOutline" size={36} color="#000" />}</span>
        <span class="room-card-name">{r.name || t('groupFallbackName')}</span>
      </a>
    ))}</div>
  );
}

// A custom section in its SheAdmin style: carousel, list (three rows), grid
// (six, two to a row) or spotlight (a large card with background and subtitle).
function CustomSection({ section, byId, joinedIds }) {
  const entries = section.items.map(item => [item, byId.get(item.targetId)]).filter(([, room]) => room);
  if (!entries.length) return null;
  const rooms = entries.map(([, room]) => room);
  let body;
  if (section.style === 'list') body = rooms.slice(0, 3).map(r => <Room key={r.id} room={r} joined={joinedIds.has(String(r.id))} />);
  else if (section.style === 'grid') body = <div class="room-grid">{rooms.slice(0, 6).map(r => <Room key={r.id} room={r} joined={joinedIds.has(String(r.id))} />)}</div>;
  else if (section.style === 'spotlight') {
    body = (
      <div class="large-cards">{entries.map(([item, room]) => (
        <a key={room.id} class="large-card room-spotlight" href={roomHref(room, joinedIds.has(String(room.id)))}
          style={item.backgroundUrl || room.avatar_url ? { backgroundImage: `url("${currentUrl(item.backgroundUrl || room.avatar_url).replace(/"/g, '%22')}")` } : null}>
          <span class="large-card-text"><strong>{room.name || t('groupFallbackName')}</strong>{item.subtitle && <span>{item.subtitle}</span>}</span>
        </a>
      ))}</div>
    );
  } else body = <RoomStrip rooms={rooms} joinedIds={joinedIds} />;
  return <section>{section.title.trim() && <h3 class="section-title">{section.title}</h3>}{body}</section>;
}

// main_app_shell.dart: Create group (createRoom checks the restriction first).
async function createRoom() {
  const blocked = await groupFeatureRestriction();
  if (blocked) { toast(blocked); return; }
  location.hash = '/create/group';
}

export default function Groups() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(!!session());
  const [sections, setSections] = useState([]);
  useEffect(() => { loadHomeSections('groups').then(setSections); }, []);
  useEffect(() => onSession(s => setSignedIn(!!s)), []);
  useEffect(() => {
    if (!signedIn) return;
    const load = () => sb.rpc('get_tea_rooms_home').then(({ data, error }) => {
      if (error) { setFailed(true); return; }
      setFailed(false);
      setData(data || {});
    });
    load();
    // Back from a group (joined, left, created, dissolved): the lists are read again.
    const onHash = () => { if ((location.hash.replace(/^#/, '') || '/') === '/') load(); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [signedIn]);
  if (!signedIn) return <div class="signin-prompt"><a class="pill-btn" href={loginUrl()}>{t('login')}</a></div>;
  const bar = <FabBar primary={[{ label: t('createTeaRoom'), onClick: createRoom }]} />;
  if (failed) return <><p class="empty">{t('loadFailed')}</p>{bar}</>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;
  const joined = data.joined || [], all = data.all || [], recommended = data.recommended || [];
  const joinedIds = new Set(joined.map(r => String(r.id)));
  const byId = new Map(all.map(r => [String(r.id), r]));
  const custom = anchor => sectionsAbove(sections, anchor).map(sec => <CustomSection key={sec.id} section={sec} byId={byId} joinedIds={joinedIds} />);
  return (
    <div class="groups">
      {custom('recommended')}
      {recommended.length > 0 && <><h3 class="section-title">{t('recommend')}</h3><RoomStrip rooms={recommended} joinedIds={joinedIds} /></>}
      {custom('joined')}
      {!joined.length && !all.length && !recommended.length && <p class="empty">{t('noContent')}</p>}
      {joined.length > 0 && <><h3 class="section-title">{t('joinedRooms')}</h3>{joined.map(r => <Room key={r.id} room={r} joined />)}</>}
      {custom('all')}
      {all.length > 0 && <><h3 class="section-title">{t('allRooms')}</h3>{all.map(r => <Room key={r.id} room={r} joined={joinedIds.has(String(r.id))} />)}</>}
      {custom('end')}
      {bar}
    </div>
  );
}
