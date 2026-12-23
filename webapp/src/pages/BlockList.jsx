import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { Avatar } from '../components/Avatar.jsx';
import { toast } from '../ui.js';

// block_list_page.dart: blocked authors (blocks + their profiles in one
// query). The app unblocks with a swipe; the web shows the same Unblock as a
// button on the row.
export default function BlockList() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(() => new Set());
  const load = async () => {
    setFailed(false); setRows(null);
    const { data, error } = await sb.from('blocks')
      .select('blocked_author_id,profiles:profiles!blocks_blocked_author_id_fkey(id,nickname,avatar_url)')
      .eq('user_id', uid());
    if (error) { setFailed(true); setRows([]); return; }
    setRows(data || []);
  };
  useEffect(() => { load(); }, []);
  const unblock = async id => {
    if (busy.has(id)) return;
    setBusy(s => new Set(s).add(id));
    const { error } = await sb.from('blocks').delete().eq('user_id', uid()).eq('blocked_author_id', id);
    setBusy(s => { const n = new Set(s); n.delete(id); return n; });
    if (error) { toast(t('opFailed')); return; }
    setRows(list => list.filter(r => r.blocked_author_id !== id));
  };
  return (
    <div>
      <h1 class="page-title">{t('blockList')}</h1>
      {!rows && <div class="page-loading"><span class="spinner" /></div>}
      {failed && <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>}
      {rows && !rows.length && !failed && <p class="empty">{t('noBlockedUsers')}</p>}
      {rows && rows.map(r => (
        <div key={r.blocked_author_id} class="person-row">
          <Avatar url={r.profiles?.avatar_url} size={40} onClick={() => go(`/user/${r.blocked_author_id}`)} />
          <div class="person-main" onClick={() => go(`/user/${r.blocked_author_id}`)}><strong>{r.profiles?.nickname || t('unknownUser')}</strong></div>
          <button class="follow-btn on" disabled={busy.has(r.blocked_author_id)} onClick={() => unblock(r.blocked_author_id)}>{t('unblock')}</button>
        </div>
      ))}
    </div>
  );
}
