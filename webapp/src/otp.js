import { t } from './i18n.js';
import { sb } from './sb.js';

// otp_requests.dart: email codes go through the auth-guard function, which
// enforces the cooldown, hourly/daily caps and abuse blocks. The first
// request carries the human-check token; the answer holds a short-lived
// human pass for this browser, so resends skip the check. The device id and
// pass are stored under the same names as the website's own pages.
const DEVICE_KEY = 'shesay-device-id';
const PASS_KEY = 'shesay-human-pass';

function deviceId() {
  let id = null;
  try { id = localStorage.getItem(DEVICE_KEY); } catch (_) {}
  if (!id || id.length < 8) {
    id = crypto.randomUUID ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(DEVICE_KEY, id); } catch (_) {}
  }
  return id;
}

function heldPass() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PASS_KEY) || 'null');
    return saved && saved.expiresAt > Date.now() + 15000 ? saved : null;
  } catch (_) { return null; }
}
export const hasHumanPass = () => Boolean(heldPass());

function keepPass(body) {
  if (typeof body.pass !== 'string' || typeof body.expiresAt !== 'number') return;
  try { sessionStorage.setItem(PASS_KEY, JSON.stringify({ pass: body.pass, expiresAt: body.expiresAt })); } catch (_) {}
}

export class OtpError extends Error {
  constructor(code, retryAfter, message) { super(message || code); this.code = code; this.retryAfter = retryAfter; this.serverMessage = message; }
}

// purpose: change_email (signed in: the request carries the account's token).
export async function sendCode({ email, purpose, captchaToken }) {
  const held = heldPass();
  const body = { action: 'sendCode', email: email.trim(), purpose, deviceId: deviceId() };
  if (held) body.pass = held.pass; else if (captchaToken) body.captchaToken = captchaToken;
  const { data: { session } } = await sb.auth.getSession();
  let data = {}, ok = false;
  try {
    const res = await fetch('https://api.shesayllc.com/functions/v1/auth-guard', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: 'sb_publishable_JsggCmnvB1Q50l5z2W11Uw_AfKLxCx7',
        ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    data = await res.json().catch(() => ({}));
    ok = res.ok;
  } catch (_) {}
  keepPass(data);
  if (ok && data.ok === true) return;
  if (data.error === 'captcha_required') { try { sessionStorage.removeItem(PASS_KEY); } catch (_) {} }
  throw new OtpError(data.error || 'send_failed', data.retryAfter ?? null, data.message || null);
}

// otpRequestErrorText: server reasons, never raw errors.
export function otpErrorText(error) {
  if (!(error instanceof OtpError)) return t('sendFailed');
  switch (error.code) {
    case 'captcha_required': return t('completeCaptcha');
    case 'cooldown': return t('otpCooldown', { seconds: error.retryAfter ?? 60 });
    case 'hourly_limit': return t('otpHourlyLimit');
    case 'daily_limit': return t('otpDailyLimit');
    case 'ten_day_limit': return t('otpTenDayLimit');
    case 'blocked': return t('otpBlocked');
    // No account for this email: the same text as any failed send.
    case 'otp_disabled': return t('sendFailed');
    default: return error.serverMessage || t('sendFailed');
  }
}
