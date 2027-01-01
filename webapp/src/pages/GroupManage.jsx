import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { currentUrl } from '../media.js';
import { toast } from '../ui.js';
import { RoomAvatar } from '../components/RoomAvatar.jsx';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { usesPending } from '../pendingUploads.js';
import { usePictures } from '../uploadNotice.js';
import { Sheet } from '../components/Sheet.jsx';
import { ask } from '../components/dialogs.jsx';
import { Icon } from '../icons.jsx';
import { fetchInfo, myStanding, removeOldMedia, displayName } from '../groups.js';

// tea_room_manage_page.dart: laid out like Account management. The owner
// edits the group's picture, name (15 characters), intro (200) and
// background; owner and admins open Group notice, Join requests (with the
// number waiting) and Member management; the owner can dissolve the group.
// l10n: manageRoom editRoomName roomName nameUpdated updateFailed editRoomIntro enterRoomIntro bioUpdated backgroundUpdated
// l10n: avatarUpdated uploadFailed roomBackground teaRoomNotice joinRequests memberManage dissolveRoom dissolveConfirm roomDissolved
// l10n: dissolveFailed confirm noIntro unset loadFailed ok cancel
export default function GroupManage({ id }) {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [edit, setEdit] = useState(null); // { field: 'name' | 'description', value }
  const [picking, setPicking] = useState(null); // 'avatar_url' | 'background_image_url'
  const [dissolving, setDissolving] = useState(false);
  useEffect(() => {
    fetchInfo(id).then(b => setInfo(myStanding(b))).catch(() => setFailed(true));
    // Join requests are member rows with status 'applied'; the count is shown here.
    sb.from('tea_room_members').select('user_id').eq('room_id', id).eq('status', 'applied')
      .then(({ data, error }) => { if (!error) setPendingCount((data || []).length); });
  }, [id]);
  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!info) return <div class="page-loading"><span class="spinner" /></div>;
  const room = info.room || {};
  const base = `#/group/${encodeURIComponent(id)}`;
  const patch = values => setInfo(i => ({ ...i, room: { ...i.room, ...(typeof values === 'function' ? values(i.room) : values) } }));

  const saveText = async () => {
    const { field, value } = edit;
    const v = value.trim();
    setEdit(null);
    if (field === 'name' && !v) return;
    if (field === 'description' && v === (room.description || '').trim()) return;
    const { error } = await sb.from('tea_rooms').update({ [field]: v }).eq('id', id);
    if (error) { toast(t('updateFailed')); return; }
    patch({ [field]: v });
    toast(t(field === 'name' ? 'nameUpdated' : 'bioUpdated'));
  };
  // Shown at once, saved when it is stored.
  const pickImage = async ([{ url }]) => {
    const field = picking, before = room[field];
    setPicking(null);
    patch({ [field]: url });
    const saved = await usePictures([url], {
      spot: `${field} ${id}`, done: t(field === 'avatar_url' ? 'avatarUpdated' : 'backgroundUpdated'), failed: () => t('uploadFailed'),
      save: async () => { const { error } = await sb.from('tea_rooms').update({ [field]: url }).eq('id', id); if (error) throw error; },
    });
    if (!saved) { patch(now => (now[field] === url ? { [field]: before } : {})); return; }
    // A new group picture replaces the old one, which is removed from storage.
    if (field === 'avatar_url' && before && !usesPending(before)) removeOldMedia(before);
  };
  const dissolve = async () => {
    if (dissolving) return;
    if (!(await ask({ title: t('dissolveRoom'), message: t('dissolveConfirm'), confirmLabel: t('confirm'), danger: true }))) return;
    setDissolving(true);
    const { error } = await sb.from('tea_rooms').delete().eq('id', id);
    setDissolving(false);
    if (error) { toast(t('dissolveFailed')); return; }
    toast(t('roomDissolved'));
    location.hash = '/';
  };

  return (
    <div class="settings-page group-manage">
      <h1 class="page-title">{t('manageRoom')}</h1>
      {dissolving && <div class="page-loading small"><span class="spinner" /></div>}
      {info.isOwner && (
        <div class="account-head">
          <button class="avatar-edit" onClick={() => setPicking('avatar_url')}><RoomAvatar room={room} size={60} /><span class="edit-badge"><Icon name="edit" size={14} color="#000" /></span></button>
          <button class="account-line" onClick={() => setEdit({ field: 'name', value: room.name || '' })}>
            <span class="account-nick">{(room.name || '').trim() ? displayName(room) : t('unset')}</span><span class="edit-badge inline"><Icon name="edit" size={14} color="#000" /></span>
          </button>
          <button class="account-line" onClick={() => setEdit({ field: 'description', value: room.description || '' })}>
            <span class="account-bio">{(room.description || '').trim() || t('noIntro')}</span><span class="edit-badge inline"><Icon name="edit" size={14} color="#000" /></span>
          </button>
        </div>
      )}
      {info.isOwner && (
        <button class="settings-row" onClick={() => setPicking('background_image_url')}>
          <span>{t('roomBackground')}</span>
          <span class="row-end">{room.background_image_url && <img class="row-thumb" src={currentUrl(room.background_image_url)} alt="" />}<Icon name="chevronRight" size={20} color="#9e9e9e" /></span>
        </button>
      )}
      <a class="settings-row" href={`${base}/notices`}><span>{t('teaRoomNotice')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href={`${base}/requests`}><span>{pendingCount > 0 ? `${t('joinRequests')} (${pendingCount})` : t('joinRequests')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href={`${base}/members`}><span>{t('memberManage')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      {info.isOwner && <button class="settings-row danger-row" disabled={dissolving} onClick={dissolve}><span>{t('dissolveRoom')}</span></button>}
      {edit && (
        <Sheet title={t(edit.field === 'name' ? 'editRoomName' : 'editRoomIntro')} confirmLabel={t('ok')} onClose={() => setEdit(null)} onConfirm={saveText}>
          <input class="underline-input" autoFocus maxLength={edit.field === 'name' ? 15 : 200} value={edit.value}
            placeholder={t(edit.field === 'name' ? 'roomName' : 'enterRoomIntro')} onInput={e => setEdit({ ...edit, value: e.currentTarget.value })} />
        </Sheet>
      )}
      {picking && <CloudPicker only="images" max={1} onClose={() => setPicking(null)} onPick={pickImage} />}
    </div>
  );
}
