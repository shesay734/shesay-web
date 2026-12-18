import { t } from './i18n.js';

// The app's snack bar: one short message at the bottom.
let timer = 0;
export function toast(message) {
  let node = document.getElementById('toast');
  if (!node) { node = document.createElement('div'); node.id = 'toast'; node.className = 'toast'; document.body.append(node); }
  node.textContent = message;
  node.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { node.hidden = true; }, 2200);
}

// Balances are stored in USD; shown as credits (10 per USD), trailing zeros trimmed.
export function credits(usd) {
  const n = Number((Number(usd || 0) * 10).toFixed(6));
  const amount = n.toLocaleString(undefined, { maximumFractionDigits: 6 });
  return n === 1 ? t('creditsAmountOne', { amount }) : t('creditsAmountOther', { amount });
}
