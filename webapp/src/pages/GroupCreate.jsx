import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { toast } from '../ui.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { RoomAvatar } from '../components/RoomAvatar.jsx';
import { Icon } from '../icons.jsx';
import { Field } from '../components/Field.jsx';
import { goBack } from '../router.js';
import { restrictionMessage } from '../restrictions.js';
import { usesPending } from '../pendingUploads.js';
import { usePictures } from '../uploadNotice.js';

// tea_rooms_page.dart CreateTeaRoomPage: picture, name (15), intro (200) and
// how people join (directly, or after review), then Create. Item 204: the
// group's id is made here, so a repeat tap or a retry after a failure never
// makes a second group; the owner is added as its first member.
// l10n: createTeaRoom name enterRoomName intro enterRoomIntro joinMethod directJoin needReview create createSuccess operationFailedRetry
export default function GroupCreate() {
  const [name, setName] = useState('');
  const [intro, setIntro] = useState('');
  const [avatar, setAvatar] = useState(null);
  const [approval, setApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const roomId = useRef(crypto.randomUUID());

  const create = async () => {
    if (busy) return;
    const n = name.trim();
    if (!n) { toast(t('enterRoomName')); return; }
    setBusy(true);
    // Still uploading: the group is there at once and gets it afterwards.
    const later = usesPending(avatar || '');
    try {
      const room = await sb.from('tea_rooms').insert({ id: roomId.current, name: n, description: intro.trim(), avatar_url: later ? null : avatar, require_approval: approval, owner_id: uid() });
      // 23505: created by the previous attempt.
      if (room.error && room.error.code !== '23505') throw room.error;
      const member = await sb.from('tea_room_members').insert({ room_id: roomId.current, user_id: uid(), role: 'owner', status: 'joined' });
      if (member.error && member.error.code !== '23505') throw member.error;
      if (later) {
        usePictures([avatar], {
          spot: `avatar_url ${roomId.current}`, done: t('avatarUpdated'), failed: () => t('uploadFailed'),
          save: async () => { const { error } = await sb.from('tea_rooms').update({ avatar_url: avatar }).eq('id', roomId.current); if (error) throw error; },
        });
      }
      toast(t('createSuccess'));
      goBack();
    } catch (error) {
      toast(restrictionMessage(error) || t('operationFailedRetry'));
    } finally { setBusy(false); }
  };

  const option = (label, on, onClick) => (
    <button type="button" class="join-option" onClick={onClick}><span class={`pick round${on ? ' on' : ''}`} />{label}</button>
  );
  return (
    <div class="settings-page group-create">
      <h1 class="page-title">{t('createTeaRoom')}</h1>
      <div class="group-create-body">
        <button class="avatar-edit" onClick={() => setPicking(true)}><RoomAvatar room={{ avatar_url: avatar }} size={60} /><span class="edit-badge"><Icon name="edit" size={14} color="#000" /></span></button>
        <Field label={t('name')} value={name} maxLength={15} placeholder={t('enterRoomName')} onInput={setName} />
        <Field label={t('intro')} value={intro} maxLength={200} placeholder={t('enterRoomIntro')} onInput={setIntro} />
        <h3 class="join-title">{t('joinMethod')}</h3>
        <div class="join-options">
          {option(t('directJoin'), !approval, () => setApproval(false))}
          {option(t('needReview'), approval, () => setApproval(true))}
        </div>
        <div class="group-create-actions"><button class="pill-btn dark" disabled={busy} onClick={create}>{busy ? <span class="spinner small" /> : t('create')}</button></div>
      </div>
      {picking && <CloudPicker only="images" max={1} onClose={() => setPicking(false)} onPick={([item]) => { setPicking(false); setAvatar(item.url); }} />}
    </div>
  );
}
