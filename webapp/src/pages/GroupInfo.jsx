import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { currentUrl } from '../media.js';
import { profileAccent } from '../accent.js';
import { toast } from '../ui.js';
import { Avatar } from '../components/Avatar.jsx';
import { RoomAvatar } from '../components/RoomAvatar.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { ask } from '../components/dialogs.jsx';
import { Icon } from '../icons.jsx';
import { fetchInfo, myStanding, list, announcementHasText, shareLink, displayName } from '../groups.js';

// tea_room_info_page.dart: the group's main page. The cover with its
// picture, name and member count; the intro; Member and Admin (to the member
// list); the notice board. Manage group (owner and admins), Apply to join or
// Leave group, and Share (copies the group's link).
// l10n: membersJoined noIntro member admin noticeBoard noNotice manageRoom applyJoin joinSubmitted leaveRoom leaveRoomConfirm
// l10n: leftRoom leaveFailed joinRequestSent joinedRoom applyFailed teaRoomLinkCopied roomUnavailable loadFailed user share ok
export default function GroupInfo({ id }) {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [bg, setBg] = useState(null); // { url, color, dark } once the picture's colour is known
  const load = () => fetchInfo(id).then(bundle => {
    setFailed(false);
    setInfo({ ...myStanding(bundle), announcements: list(bundle.announcements).filter(announcementHasText) });
  }).catch(() => setFailed(true));
  useEffect(() => { load(); }, [id]);
  const room = info?.room;
  const bgUrl = (room?.background_image_url || '').trim();
  useEffect(() => {
    if (!bgUrl) { setBg(null); return; }
    let live = true;
    const url = currentUrl(bgUrl);
    profileAccent(url, null).then(accent => { if (live) setBg({ url, ...(accent || {}) }); }).catch(() => live && setBg({ url }));
    return () => { live = false; };
  }, [bgUrl]);
  useEffect(() => { if (room) document.title = `${displayName(room)} · SheSay`; }, [room]);

  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!info) return <div class="page-loading"><span class="spinner" /></div>;
  if (info.unavailable) return <p class="empty">{t('roomUnavailable')}</p>;

  // Joining: the group joins directly or makes a request, as it is set up.
  const apply = async () => {
    const { data, error } = await sb.rpc('apply_to_join_tea_room', { p_room_id: id });
    if (error) { toast(t('applyFailed')); return; }
    const status = data && typeof data === 'object' ? String(data.status || '') : '';
    toast(t(status === 'applied' ? 'joinRequestSent' : 'joinedRoom'));
    // Opened as a non-member's entry: once in, the group's chat replaces this page.
    if (status !== 'applied') { location.replace(`#/group/${encodeURIComponent(id)}`); return; }
    load();
  };
  const leave = async () => {
    if (!(await ask({ title: t('leaveRoom'), message: t('leaveRoomConfirm'), confirmLabel: t('ok'), danger: true }))) return;
    const { error } = await sb.from('tea_room_members').delete().eq('room_id', id).eq('user_id', uid());
    if (error) { toast(t('leaveFailed')); return; }
    toast(t('leftRoom'));
    load();
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(shareLink(id)); toast(t('teaRoomLinkCopied')); } catch (_) { toast(shareLink(id)); }
  };

  const members = info.members;
  const managers = members.filter(m => m.role === 'owner' || m.role === 'admin');
  const membersHref = `#/group/${encodeURIComponent(id)}/members`;
  const person = m => (
    <span key={m.user_id} class="group-person">
      <Avatar url={m.profiles?.avatar_url} size={44} />
      <span>{(m.profiles?.nickname || '').trim() || t('user')}</span>
    </span>
  );
  const shown = !!bg;
  const dark = shown && bg.dark;
  return (
    <div class="group-info">
      <header class={`profile-head group-head${shown ? ' has-bg' : ''}${dark ? ' dark' : ''}`}>
        {shown && <img class="profile-bg" src={bg.url} alt="" crossOrigin="anonymous" />}
        {bg?.color && <span class="profile-bg-fade" style={{ background: `linear-gradient(to top, ${bg.color}, ${bg.color}00)` }} />}
        <span class="group-head-avatar"><RoomAvatar room={room} size={82} /></span>
        <div class="profile-who">
          <div class="profile-name">{room?.name || t('groupFallbackName')}</div>
          <div class="profile-followers">{t('membersJoined', { count: members.length })}</div>
        </div>
      </header>
      <p class={`profile-bio${shown ? ' has-bg' : ''}${dark ? ' dark' : ''}`} style={shown ? { background: bg.color || '#fff' } : null}>{room?.description || t('noIntro')}</p>
      <a class="group-section-head" href={membersHref}><span>{t('member')}</span><Icon name="chevronRight" size={20} color="#000" /></a>
      <div class="group-people scroll">{members.map(person)}</div>
      <a class="group-section-head" href={membersHref}><span>{t('admin')}</span><Icon name="chevronRight" size={20} color="#000" /></a>
      <div class="group-people">{managers.map(person)}</div>
      <h3 class="group-section-head plain">{t('noticeBoard')}</h3>
      {!info.announcements.length
        ? <p class="empty small group-empty">{t('noNotice')}</p>
        : info.announcements.map(a => (
            <div key={a.id} class="group-notice">
              {a.title && <strong>{a.title}</strong>}
              <p>{a.content || ''}</p>
            </div>
          ))}
      <FabBar primary={[
        info.manager && { label: t('manageRoom'), href: `#/group/${encodeURIComponent(id)}/manage` },
        // A request already sent waits for approval: nothing to do.
        !info.joined && (info.applied ? { label: t('joinSubmitted'), onClick: () => {} } : { label: t('applyJoin'), onClick: apply }),
        info.joined && !info.isOwner && { label: t('leaveRoom'), onClick: leave },
        { label: t('share'), onClick: share },
      ]} />
    </div>
  );
}
