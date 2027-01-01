import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { hashQuery } from '../router.js';
import { Icon } from '../icons.jsx';
import { toast, credits } from '../ui.js';
import { dateTime } from '../format.js';

// wallet_page.dart + the top-up page (payment_checkout_page.dart, Stripe and
// gift card). Records are listed only; buying content stays in the app.
const PACKAGES = { 5: 50, 10: 100, 20: 200, 50: 500 };

function recordLabel(r) {
  const target = r.target_name || t('contentLabel');
  switch (r.type) {
    case 'author_subscription': return t('subscribeAuthorWith', { target });
    case 'publication_subscription': return t('subscribePublicationWith', { target });
    case 'content_purchase': return t('purchaseContentWith', { target });
    case 'cloud_storage': return `${t('cloudStorage')} · ${target}`;
    case 'recharge': return t('rechargeAction');
    case 'system_gift': case 'other': return t('reportCategoryOther');
    default: return t('walletTransactions');
  }
}
const REFUND = { requested: 'awaitingRefund', timed_out: 'refundStageTimedOut', manual_review: 'refundStageAppealed', rejected: 'refundRejected', refunded: 'statusRefunded' };
const STATUS = { pending: 'statusProcessing', completed: 'statusCompleted', failed: 'statusFailed', refunded: '', cancelled: 'statusCancelled' };
// l10n: awaitingRefund refundStageTimedOut refundStageAppealed refundRejected statusRefunded statusProcessing statusCompleted statusFailed statusCancelled

// l10n: stripeTopUpCredited signInBeforeGiftCard giftCardCodeNotFound giftCardAlreadyUsed giftCardRedeemFailed statusFailed
export default function Wallet() {
  const [bundle, setBundle] = useState(null);
  const [topUp, setTopUp] = useState(false);
  const load = async () => {
    const { data, error } = await sb.rpc('get_wallet_bundle');
    if (error) toast(t('walletLoadFailed'));
    setBundle(data || { records: [] });
    return data;
  };
  useEffect(() => { load().then(followReturn); }, []);

  // Back from Stripe: the webhook settles the top-up, so wait for it.
  async function followReturn() {
    const q = hashQuery();
    const result = q.get('topup');
    if (!result) return;
    history.replaceState(history.state, '', `${location.pathname}#/wallet`);
    if (result === 'cancelled') {
      let sessionId = '';
      try { sessionId = sessionStorage.getItem('stripeCheckoutSession') || ''; sessionStorage.removeItem('stripeCheckoutSession'); } catch (_) {}
      await sb.functions.invoke('stripe-checkout', { body: { action: 'cancel', sessionId } }).catch(() => null);
      toast(t('stripeTopUpCancelled'));
      load();
      return;
    }
    const sessionId = q.get('session_id');
    for (let i = 0; i < 10; i++) {
      const { data } = await sb.from('wallet_transactions').select('status').eq('user_id', uid()).eq('external_order_id', sessionId).maybeSingle();
      if (data && data.status !== 'pending') { toast(t(data.status === 'completed' ? 'stripeTopUpCredited' : 'statusFailed')); load(); return; }
      await new Promise(r => setTimeout(r, 3000));
    }
    toast(t('stripeTopUpProcessing'));
    load();
  }

  if (!bundle) return <div class="page-loading"><span class="spinner" /></div>;
  if (topUp) return <TopUp onDone={() => { setTopUp(false); load(); }} />;
  const frozen = Number(bundle.wallet?.frozen_balance || 0);
  return (
    <div class="wallet-page">
      <h1 class="page-title">{t('walletOfUser', { name: bundle.profile?.nickname || t('user') })}</h1>
      <div class="wallet-balance">
        <strong>{credits(bundle.wallet?.balance)}</strong>
        <button class="pill-btn solid" onClick={() => setTopUp(true)}>{t('rechargeAction')}</button>
      </div>
      {frozen > 0 && <p class="wallet-note">{t('walletFrozenCredits', { amount: credits(frozen) })}</p>}
      <h2 class="wallet-sub">{t('usageRecords')}</h2>
      {!bundle.records?.length && <p class="empty small">{t('noUsageRecords')}</p>}
      {(bundle.records || []).map(r => {
        const amount = Number(r.amount || 0);
        const refund = REFUND[r.refund_status];
        return (
          <div key={r.id} class={`record${r.refund_status === 'refunded' ? ' faded' : ''}`}>
            <span class="record-icon"><Icon name={['recharge', 'system_gift', 'other'].includes(r.type) ? 'wallet' : 'receipt'} size={19} /></span>
            <div class="record-main"><strong>{recordLabel(r)}</strong><span>{dateTime(r.created_at)}</span></div>
            <div class="record-side"><strong>{amount >= 0 ? '+' : '-'}{credits(Math.abs(amount))}</strong>
              <span class={refund ? 'purple' : ''}>{refund ? t(refund) : STATUS[r.status] === '' ? '' : t(STATUS[r.status] || 'statusCompleted')}</span></div>
          </div>
        );
      })}
    </div>
  );
}

function TopUp({ onDone }) {
  const [amount, setAmount] = useState(10);
  const [method, setMethod] = useState('stripe');
  const [promos, setPromos] = useState({});
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => {
    sb.rpc('get_active_top_up_promotions', { target_channel: 'stripe' }).then(({ data }) => {
      const map = {};
      for (const p of data || []) { const a = Number(p.amount_usd), b = Number(p.bonus_points); if (b > 0 && !map[a]) map[a] = b; }
      setPromos(map);
    });
  }, []);
  const total = a => PACKAGES[a] + (promos[a] || 0);
  const pay = async () => {
    setBusy(true);
    const { data, error } = await sb.functions.invoke('stripe-checkout', { body: { amountUsd: amount } });
    if (error || !data?.url) { setBusy(false); toast(t('opFailed')); return; }
    try { sessionStorage.setItem('stripeCheckoutSession', data.sessionId || ''); } catch (_) {}
    location.assign(data.url);
  };
  const redeem = async () => {
    const value = code.trim();
    if (!value) { toast(t('enterGiftCardCode')); return; }
    setBusy(true);
    const { data, error } = await sb.rpc('redeem_gift_card', { target_code: value });
    setBusy(false);
    if (error) {
      const m = String(error.message || '').toLowerCase();
      toast(t(m.includes('sign in is required') ? 'signInBeforeGiftCard' : m.includes('code is required') ? 'enterGiftCardCode' : m.includes('not found') ? 'giftCardCodeNotFound' : m.includes('already been used') ? 'giftCardAlreadyUsed' : 'giftCardRedeemFailed'));
      return;
    }
    toast(t('giftCardRedeemSuccess', { amount: credits(data) }));
    onDone();
  };
  const fmt = n => t(n === 1 ? 'creditsAmountOne' : 'creditsAmountOther', { amount: n.toLocaleString() });
  return (
    <div class="wallet-page">
      <h1 class="page-title">{t('walletTopUp')}</h1>
      <div class="topup-summary"><span>{t('thisTopUp')}</span><strong>${amount} · {fmt(total(amount))}</strong></div>
      <div class="topup-grid">
        {Object.keys(PACKAGES).map(Number).map(a => (
          <button key={a} class={`topup-tile${a === amount ? ' on' : ''}`} disabled={method !== 'stripe'} onClick={() => setAmount(a)}>
            <strong>{fmt(PACKAGES[a])}</strong><span>${a}</span>{promos[a] && <small>+{fmt(promos[a]).replace(' ', '')}</small>}
          </button>
        ))}
      </div>
      <h2 class="wallet-sub">{t('paymentMethod')}</h2>
      <label class="round-check"><input type="checkbox" checked={method === 'stripe'} onChange={e => e.currentTarget.checked && setMethod('stripe')} /><span class="round-box" />{t('stripeCardMethod')}</label>
      <label class="round-check"><input type="checkbox" checked={method === 'gift'} onChange={e => e.currentTarget.checked && setMethod('gift')} /><span class="round-box" />{t('giftCardLabel')}</label>
      {method === 'gift' && (
        <div class="code-line">
          <input class="underline-input" value={code} maxLength={64} autoCapitalize="characters" spellcheck={false} placeholder={t('redeemCodeLabel')} onInput={e => setCode(e.currentTarget.value)} onKeyDown={e => e.key === 'Enter' && redeem()} />
        </div>
      )}
      <p class="wallet-note">{t('nonRefundableFeeNote')}</p>
      <div class="sheet-actions">
        <button class="sheet-cancel" onClick={onDone}>{t('cancel')}</button>
        <button class="sheet-confirm" disabled={busy} onClick={method === 'stripe' ? pay : redeem}>{method === 'stripe' ? t('stripePayAction') : t('redeemAction')}</button>
      </div>
    </div>
  );
}
