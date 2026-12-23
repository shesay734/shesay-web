import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { Avatar } from '../components/Avatar.jsx';
import { FabBar } from '../components/FabBar.jsx';
import { ask, choose } from '../components/dialogs.jsx';
import { fetchInfo, myStanding } from '../groups.js';

// tea_room_members_page.dart: the joined members (by joining time) with Owner
// and Admin beside them. Owner and admins get Manage → Select all / Confirm /
// Cancel; Confirm opens Remove from group, Block and remove from group, and
// (owner only) Set or Unset admin and Transfer group. Nobody manages the
// owner, and only the owner manages admins.
// l10n: teaMembers owner admin user manage selectAllAction confirm cancel selectMembersFirst removeFromGroup blockAndRemoveFromGroup
// l10n: setAdmin unsetAdmin transferGroup removeMembersConfirm blockMembersConfirm setMembersAdminConfirm transferOwnershipConfirm
// l10n: ownershipTransferred opFailed yes ok loadFailed
export default function GroupMembers({ id }) {
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const load = () => fetchInfo(id).then(b => { setFailed(false); setInfo(myStanding(b)); }).catch(() => setFailed(true));
  useEffect(() => { load(); }, [id]);
  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!info) return <div class="page-loading"><span class="spinner" /></div>;

  const { members, manager, isOwner } = info;
  const selectable = m => m.role !== 'owner' && (isOwner || m.role !== 'admin');
  const toggle = key => setPicked(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const end = () => { setManaging(false); setPicked(new Set()); };
  const confirmMenu = async () => {
    const chosen = members.filter(m => picked.has(String(m.user_id)));
    if (!chosen.length) { toast(t('selectMembersFirst')); return; }
    const allAdmins = chosen.every(m => m.role === 'admin');
    const action = await choose([
      { label: t('removeFromGroup'), value: 'remove' },
      { label: t('blockAndRemoveFromGroup'), value: 'block' },
      isOwner && { label: t(allAdmins ? 'unsetAdmin' : 'setAdmin'), value: 'role' },
      isOwner && { label: t('transferGroup'), value: 'transfer', disabled: !(chosen.length === 1 && chosen[0].role === 'admin') },
    ]);
    if (!action) return;
    const ids = chosen.map(m => String(m.user_id));
    const check = ({ error }) => { if (error) throw error; };
    try {
      if (action === 'remove') {
        if (!(await ask({ title: t('removeFromGroup'), message: t('removeMembersConfirm'), confirmLabel: t('ok'), danger: true }))) return;
        check(await sb.from('tea_room_members').delete().eq('room_id', id).in('user_id', ids));
      } else if (action === 'block') {
        if (!(await ask({ title: t('blockAndRemoveFromGroup'), message: t('blockMembersConfirm'), confirmLabel: t('yes'), danger: true }))) return;
        check(await sb.rpc('block_tea_room_members', { p_room_id: id, p_user_ids: ids }));
      } else if (action === 'role') {
        if (!allAdmins && !(await ask({ title: t('setAdmin'), message: t('setMembersAdminConfirm'), confirmLabel: t('ok'), danger: true }))) return;
        check(await sb.from('tea_room_members').update({ role: allAdmins ? 'member' : 'admin' }).eq('room_id', id).in('user_id', ids));
      } else if (action === 'transfer') {
        if (!(await ask({ title: t('transferGroup'), message: t('transferOwnershipConfirm'), confirmLabel: t('ok'), danger: true }))) return;
        check(await sb.rpc('transfer_tea_room_ownership', { p_room_id: id, p_new_owner_id: ids[0] }));
        toast(t('ownershipTransferred'));
        // No longer the owner: the owner-only pages are left.
        location.hash = '/';
        return;
      }
      end();
      load();
    } catch (_) { toast(t('opFailed')); }
  };

  return (
    <div class="members-page">
      <h1 class="page-title members-title">{t('teaMembers')}</h1>
      {members.map(m => {
        const key = String(m.user_id);
        const can = managing && selectable(m);
        return (
          <div key={key} class="member-row" onClick={() => can && toggle(key)}>
            <Avatar url={m.profiles?.avatar_url} size={40} />
            <span class="member-name">{(m.profiles?.nickname || '').trim() || t('user')}</span>
            {(m.role === 'owner' || m.role === 'admin') && <span class="member-admin">{t(m.role === 'owner' ? 'owner' : 'admin')}</span>}
            {managing && <span class={`pick round${picked.has(key) ? ' on' : ''}${selectable(m) ? '' : ' off'}`} />}
          </div>
        );
      })}
      {manager && (
        <FabBar primary={managing
          ? [
              { label: t('selectAllAction'), ext: true, onClick: () => setPicked(new Set(members.filter(selectable).map(m => String(m.user_id)))) },
              { label: t('confirm'), ext: true, onClick: confirmMenu },
              { label: t('cancel'), ext: true, onClick: end },
            ]
          : [{ label: t('manage'), onClick: () => { setManaging(true); setPicked(new Set()); } }]} />
      )}
    </div>
  );
}
