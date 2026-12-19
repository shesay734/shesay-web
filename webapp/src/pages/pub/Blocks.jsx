import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb } from '../../sb.js';
import { toast } from '../../ui.js';
import { Avatar } from '../../components/Avatar.jsx';
import { Field } from '../../components/Field.jsx';

// publication_block_list_page.dart: block a user by UUID, unblock from the list.
// l10n: submissionBlockList enterUserUuid block unblock blockListLoadFailed retry noBlockedUsers enterValidUserUuid operationFailedCheckUuid user
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default function Blocks({ id }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const load = async () => {
    setFailed(false); setRows(null);
    const { data, error } = await sb.rpc('list_publication_blocks', { target_publication_id: id });
    if (error) { setFailed(true); setRows([]); return; }
    const list = data || [];
    const ids = list.map(r => String(r.blocked_user_id));
    const { data: profiles } = ids.length ? await sb.from('profiles').select('id,nickname,avatar_url').in('id', ids) : { data: [] };
    const byId = Object.fromEntries((profiles || []).map(p => [String(p.id), p]));
    setRows(list.map(r => ({ ...r, ...(byId[String(r.blocked_user_id)] || {}) })));
  };
  useEffect(() => { load(); }, [id]);
  const set = async (userId, blocked) => {
    if (saving || !rows) return;
    if (!UUID.test(userId)) { toast(t('enterValidUserUuid')); return; }
    setSaving(true);
    const { error } = await sb.rpc('set_publication_block', { target_publication_id: id, target_user_id: userId, blocked });
    setSaving(false);
    if (error) { toast(t('operationFailedCheckUuid')); return; }
    setText('');
    load();
  };
  return (
    <div class="members-page blocks-page">
      <h1 class="page-title">{t('submissionBlockList')}</h1>
      <form class="block-form" onSubmit={e => { e.preventDefault(); set(text.trim(), true); }}>
        <Field label="" value={text} placeholder={t('enterUserUuid')} onInput={setText}
          trailing={<button type="submit" class="pill-btn" disabled={saving || !rows}>{t('block')}</button>} />
      </form>
      {!rows ? <div class="page-loading small"><span class="spinner" /></div>
        : failed ? <p class="empty">{t('blockListLoadFailed')}<button class="link" onClick={load}>{t('retry')}</button></p>
        : !rows.length ? <p class="empty">{t('noBlockedUsers')}</p>
        : rows.map(r => (
          <div key={r.blocked_user_id} class="member-row">
            <Avatar url={r.avatar_url} size={40} />
            <span class="member-name">{r.nickname || t('user')}</span>
            <button class="link" disabled={saving} onClick={() => set(String(r.blocked_user_id), false)}>{t('unblock')}</button>
          </div>
        ))}
    </div>
  );
}
