import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';

// cancel_account_deletion_page.dart: shown instead of the web app after
// signing in to an account whose deletion is pending (within the 30 days):
// its details and Restore Account. Leaving signs out again (the app's Back;
// the web has no Back, so Sign Out stands in for it).
const two = n => String(n).padStart(2, '0');
const date = v => { const d = new Date(v || ''); return isNaN(d) ? '' : `${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()}`; };

export default function CancelDeletion({ deletion: d, onRestored }) {
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    const { error } = await sb.rpc('cancel_my_account_deletion');
    setBusy(false);
    if (error) { toast(t('deactivateFailed', { error: error.message })); return; }
    toast(t('accountRestored'));
    onRestored();
  };
  const row = (label, value) => <div class="deletion-row"><span>{label}</span><span>{value}</span></div>;
  return (
    <div class="cancel-deletion">
      <h1 class="page-title">{t('cancelAccountDeletionTitle')}</h1>
      <div class="deletion-rows">
        {row(t('accountNicknameLabel'), d.nickname || '')}
        {row(t('accountRegisteredLabel'), date(d.registered_at))}
        {row(t('deletionRequestedLabel'), date(d.requested_at))}
        {row(t('deletionRegionLabel'), d.request_location || '')}
        <button class="pill-btn block dark" disabled={busy} onClick={restore}>{t('restoreAccountAction')}</button>
        <button class="pill-btn block ghost" onClick={() => sb.auth.signOut()}>{t('logout')}</button>
      </div>
    </div>
  );
}
