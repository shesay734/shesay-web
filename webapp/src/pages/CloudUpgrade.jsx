import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast, credits } from '../ui.js';
import { formatBytes, dayOf, loadCloud } from '../cloud.js';

// cloud_upgrade_page.dart: buys Cloud Service space with credits; each credit
// adds the server's current offer (3 GB) for one month. The ring shows the space
// after the upgrade; credits are stepped or typed, and paid, on this page.
export default function CloudUpgrade() {
  const [value, setValue] = useState('1');
  const [offer, setOffer] = useState(null); // bytes per credit
  const [quota, setQuota] = useState(0);
  const [balance, setBalance] = useState(null); // USD
  const [busy, setBusy] = useState(false);
  // The same request keeps its key, so trying again after a lost connection
  // never charges twice.
  const request = useRef(null);
  useEffect(() => {
    Promise.all([loadCloud(), sb.rpc('get_wallet_bundle')]).then(([cloud, wallet]) => {
      if (wallet.error) throw wallet.error;
      setOffer(cloud.bytes_per_credit || 0);
      setQuota(Number(cloud.quota_bytes || 0));
      setBalance(Number(wallet.data?.wallet?.balance || 0));
    }).catch(() => toast(t('loadFailed')));
  }, []);
  const count = Number(value) || 0;
  const short = balance != null && balance < count / 10;
  const pay = async () => {
    if (request.current?.count !== count) request.current = { count, key: crypto.randomUUID() };
    setBusy(true);
    const { error } = await sb.rpc('buy_cloud_storage', { p_credits: count, p_bytes_per_credit: offer, p_request_key: request.current.key });
    if (error) {
      setBusy(false);
      toast(t(/insufficient wallet balance/i.test(error.message || '') ? 'insufficientBalance' : 'cannotPurchase'));
      return;
    }
    toast(t('cloudUpgradeDone'));
    location.replace('#/cloud');
  };
  const added = count * (offer || 0);
  const share = added ? added / (quota + added) : 0;
  // Not enough credits: says so and leads to the wallet's top-up.
  const buy = () => {
    if (!short) return pay();
    toast(t('insufficientBalance'));
    location.hash = '#/wallet';
  };
  return (
    <div class="upgrade-page">
      <h1 class="page-title">{t('cloudBuyMore')}</h1>
      <div class="upgrade-ring">
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle cx="110" cy="110" r="101" />
          {share > 0 && <circle class="added" cx="110" cy="110" r="101" pathLength="100" stroke-dasharray={`${share * 100} 100`} transform="rotate(-90 110 110)" />}
        </svg>
        <div>
          <span class="plus">+{formatBytes(added)}</span>
          <strong>{offer ? formatBytes(quota + added) : '—'}</strong>
          <span class="until">{t('expiryTime')} {dayOf(monthLater())}</span>
        </div>
      </div>
      <div class="upgrade-steps">
        <button aria-label="−" disabled={count <= 1} onClick={() => setValue(String(count - 1))}>−</button>
        <input aria-label={t('cloudUpgradeCredits')} value={value} inputMode="numeric" maxLength={4}
          onInput={e => { const v = e.currentTarget.value.replace(/\D/g, ''); e.currentTarget.value = v; setValue(v); }} />
        <button aria-label="+" disabled={count >= 9999} onClick={() => setValue(String(count + 1))}>+</button>
      </div>
      <p>{offer ? t('cloudUpgradeOffer', { credits: credits(0.1), size: formatBytes(offer) }) : '\u00a0'}</p>
      <button class="sheet-confirm" disabled={busy || !offer || balance == null || count < 1} onClick={buy}>
        {t('payAmount', { amount: credits(count / 10) })}
      </button>
      <p class="upgrade-balance">{balance == null ? '\u00a0' : `${t('walletBalance')} ${credits(balance)}`}</p>
    </div>
  );
}

// The last day when next month is shorter, as the server counts it.
function monthLater() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() + 1, Math.min(now.getDate(), last));
}
