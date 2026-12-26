import { useEffect, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { t, lang } from '../../i18n.js';
import { sb } from '../../sb.js';
import { toast } from '../../ui.js';
import { hashQuery } from '../../router.js';
import { Avatar } from '../../components/Avatar.jsx';
import { FabBar } from '../../components/FabBar.jsx';
import { ask } from '../../components/dialogs.jsx';

// publication_invite_list_page.dart: Invitations (or Managers with
// ?admins=1): the invite QR code with its remaining time, Refresh
// (the only thing that replaces the code), then who was invited; Manage → Delete / Cancel.
// l10n: inviteList managerList submissionInviteQr adminInviteQr refresh invitedStatus admin manage delete cancel
// l10n: deleteInviteConfirm removedUserNote inviteQrFailed noPermissionManageMembers inviteExpiryInvalid operationFailedRetryLater removeMemberFailed durationDays durationHours user
export default function Members({ id }) {
  const admins = hashQuery().get('admins') === '1';
  const type = admins ? 'administrator' : 'contributor';
  const [rows, setRows] = useState(null);
  const [qr, setQr] = useState(null); // { svg, expiresAt, type }
  const [issuing, setIssuing] = useState(false);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [, tick] = useState(0);

  const inviteError = error => t(error?.code === '42501' ? 'noPermissionManageMembers' : error?.code === '23514' ? 'inviteExpiryInvalid' : 'operationFailedRetryLater');
  const load = async () => {
    const { data, error } = await sb.rpc('list_publication_members', { target_publication_id: id });
    setRows(error ? [] : (data || []).filter(r => !admins || r.is_administrator === true));
  };
  const issue = async (kind, renew = false) => {
    if (issuing) return;
    setIssuing(true);
    const { data, error } = await sb.rpc('create_publication_invite', { target_publication_id: id, requested_type: kind, ...(renew && { renew: true }) });
    setIssuing(false);
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) { toast(error ? inviteError(error) : t('inviteQrFailed')); return; }
    const value = `shesay://publication-invite?publication_id=${id}&type=${kind}&expires_at=${encodeURIComponent(String(row.expires_at))}&token=${row.token}`;
    const code = qrcode(0, 'M');
    code.addData(value);
    code.make();
    setQr({ svg: code.createSvgTag({ cellSize: 4, margin: 0, scalable: true }), expiresAt: new Date(row.expires_at), type: kind });
  };
  useEffect(() => { load(); issue(type); }, [id, admins]);
  // The code renews itself when it runs out; the time left updates each minute.
  useEffect(() => {
    const timer = setInterval(() => { if (qr && qr.expiresAt <= new Date()) issue(qr.type); else tick(n => n + 1); }, 60000);
    return () => clearInterval(timer);
  }, [qr]);

  const remaining = () => {
    const hours = Math.min(240, Math.max(0, Math.ceil(((qr?.expiresAt || new Date()) - new Date()) / 3600000)));
    if (hours > 24) { const days = Math.ceil(hours / 24); return lang === 'en' ? `${days} days` : t('durationDays', { n: String(days) }); }
    return lang === 'en' ? `${hours} hours` : t('durationHours', { n: String(hours) });
  };
  const toggle = key => setPicked(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const remove = async () => {
    if (!picked.size) return;
    if (!(await ask({ title: t('deleteInviteConfirm'), message: t('removedUserNote'), confirmLabel: t('delete'), danger: true }))) return;
    const ids = (rows || []).filter(r => picked.has(String(r.membership_id))).map(r => String(r.user_id));
    const { error } = await sb.rpc('remove_publication_members', { target_publication_id: id, target_user_ids: ids });
    if (error) { toast(error.code ? inviteError(error) : t('removeMemberFailed')); return; }
    setPicked(new Set()); setManaging(false);
    load();
  };

  return (
    <div class="members-page">
      <h1 class="page-title members-title">{t(admins ? 'managerList' : 'inviteList')}</h1>
      <div class="invite-qr">
        {qr ? <><span class="qr-box" dangerouslySetInnerHTML={{ __html: qr.svg }} /><span class="qr-note">{remaining()}</span></>
          : issuing ? <span class="qr-box"><span class="spinner" /></span> : null}
        <span class="qr-note">{t(qr?.type === 'administrator' ? 'adminInviteQr' : 'submissionInviteQr')}</span>
        <button class="outline-capsule" disabled={issuing} onClick={() => issue(type, true)}>{t('refresh')}</button>
      </div>
      <h2 class="members-head">{t('invitedStatus')}</h2>
      {!rows ? <div class="page-loading small"><span class="spinner" /></div> : rows.map(r => {
        const key = String(r.membership_id);
        return (
          <div key={key} class="member-row" onClick={() => managing && toggle(key)}>
            <Avatar url={r.avatar_url} size={40} />
            <span class="member-name">{r.nickname || t('user')}</span>
            {r.is_administrator === true && <span class="member-admin">{t('admin')}</span>}
            {managing && <span class={`pick round${picked.has(key) ? ' on' : ''}`} />}
          </div>
        );
      })}
      <FabBar primary={managing
        ? [{ label: t('delete'), onClick: remove }, { label: t('cancel'), ext: true, onClick: () => { setManaging(false); setPicked(new Set()); } }]
        : [{ label: t('manage'), onClick: () => setManaging(true) }]} />
    </div>
  );
}
