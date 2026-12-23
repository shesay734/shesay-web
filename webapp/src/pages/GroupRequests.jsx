import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { Avatar } from '../components/Avatar.jsx';
import { ask } from '../components/dialogs.jsx';

// tea_room_join_requests_page.dart: requests to join (oldest first, from
// get_tea_room_join_requests) for the owner and admins. Approve lets the
// person in; Decline (after asking) removes the request, so they can apply
// again.
// l10n: joinRequests refresh loadFailed joinRequestsEmpty joinRequestApprove joinRequestReject joinRequestRejectConfirm
// l10n: joinRequestApproved joinRequestRejected opFailed
const when = raw => {
  const d = new Date(raw || '');
  if (Number.isNaN(d.getTime())) return String(raw || '').split('.')[0].replace('T', ' ');
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export default function GroupRequests({ id }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(null); // the user being reviewed
  const request = useRef(0);
  const load = async () => {
    const n = ++request.current;
    setLoading(true);
    const { data, error } = await sb.rpc('get_tea_room_join_requests', { p_room_id: id });
    if (n !== request.current) return;
    if (error) setFailed(true);
    else { setFailed(false); setRows(Array.isArray(data) ? data.filter(r => r && typeof r === 'object') : []); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [id]);

  const review = async (row, approve) => {
    if (busy) return;
    const user = String(row.user_id || '');
    if (!user) return;
    if (!approve && !(await ask({ title: t('joinRequestReject'), message: t('joinRequestRejectConfirm'), confirmLabel: t('joinRequestReject'), danger: true }))) return;
    setBusy(user);
    const { error } = await sb.rpc('review_tea_room_join_request', { p_room_id: id, p_user_id: user, p_approve: approve });
    setBusy(null);
    if (error) { toast(t('opFailed')); return; }
    toast(t(approve ? 'joinRequestApproved' : 'joinRequestRejected'));
    load();
  };

  return (
    <div class="settings-page group-requests">
      <div class="page-title-row">
        <h1 class="page-title">{t('joinRequests')}</h1>
        <button class="text-btn" disabled={loading || !!busy} onClick={load}>{t('refresh')}</button>
      </div>
      {loading && <div class="page-loading small"><span class="spinner" /></div>}
      {!loading && failed && <p class="empty small">{t('loadFailed')}</p>}
      {!loading && !failed && !rows.length && <p class="empty small">{t('joinRequestsEmpty')}</p>}
      {rows.map(r => {
        const user = String(r.user_id || '');
        const p = r.profiles && typeof r.profiles === 'object' ? r.profiles : {};
        return (
          <div key={user} class="member-row request-row">
            <Avatar url={p.avatar_url} size={40} />
            <span class="request-who"><span class="member-name">{p.nickname || user}</span><span class="muted">{when(r.joined_at)}</span></span>
            {busy === user ? <span class="spinner small" /> : <>
              <button class="mini-btn dark" disabled={!!busy} onClick={() => review(r, true)}>{t('joinRequestApprove')}</button>
              <button class="mini-btn" disabled={!!busy} onClick={() => review(r, false)}>{t('joinRequestReject')}</button>
            </>}
          </div>
        );
      })}
    </div>
  );
}
