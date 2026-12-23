import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session } from '../sb.js';
import { toast, credits } from '../ui.js';
import { Field } from '../components/Field.jsx';
import { ToggleTile } from '../components/Toggle.jsx';
import { humanCheck } from '../captcha.js';
import { sendCode, hasHumanPass, otpErrorText, OtpError } from '../otp.js';

// delete_account_page.dart: the warning, Keep my content, giving up the
// remaining points, the typed phrase and a code sent to the account's email.
// Submitting confirms the code (a fresh session that request_account_deletion
// checks), requests the deletion and signs out everywhere. The data is
// deleted after 30 days; signing in within them offers Restore Account.
// Frozen author points block the deletion (shown on the page).
export default function DeleteAccount() {
  const [overview, setOverview] = useState(null);
  const [keep, setKeep] = useState(false);
  const [forfeit, setForfeit] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const confirmed = useRef(null); // a code works once
  const timer = useRef(0);
  useEffect(() => {
    sb.rpc('get_account_deletion_overview').then(({ data }) => { if (data && typeof data === 'object') setOverview(data); });
    return () => clearInterval(timer.current);
  }, []);
  const email = (session()?.user?.email || '').trim();
  const frozen = Number(overview?.frozen_points || 0) > 0;
  const canSubmit = !busy && overview && !frozen && forfeit && code.trim().length >= 6 && phrase.trim() === t('confirmDeletePhrase');

  const startCooldown = (seconds = 60) => {
    clearInterval(timer.current);
    setResendIn(seconds);
    timer.current = setInterval(() => setResendIn(s => { if (s <= 1) { clearInterval(timer.current); return 0; } return s - 1; }), 1000);
  };
  const send = async () => {
    if (resendIn > 0 || !email || frozen) return;
    let captchaToken = null;
    if (!hasHumanPass()) { captchaToken = await humanCheck(); if (!captchaToken) return; }
    try {
      await sendCode({ email, purpose: 'delete_account', captchaToken });
      startCooldown();
      toast(t('codeSent'));
    } catch (e) {
      if (e instanceof OtpError && e.code === 'cooldown') startCooldown(e.retryAfter || 60);
      toast(otpErrorText(e));
    }
  };
  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      const token = code.trim();
      if (confirmed.current !== token) {
        const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
        if (error) { toast(t('codeExpiredOrWrong')); return; }
        confirmed.current = token;
      }
      const { error } = await sb.rpc('request_account_deletion', { p_keep_content: keep });
      if (error) { toast(/frozen/.test(error.message || '') ? t('deletionFrozenPoints') : t('deactivateFailed', { error: error.message })); return; }
      // Signed out right away on every device, as in the app; the message
      // stays on screen a moment before the sign-in page opens.
      toast(t('deletionRequested'));
      setTimeout(() => sb.auth.signOut({ scope: 'global' }), 1500);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="settings-page">
      <h1 class="page-title">{t('deleteAccount')}</h1>
      <div class="delete-account">
        <p class="delete-warning-title">{t('warning')}</p>
        <p class="muted-text">{t('deleteAccountWarning', { phrase: t('confirmDeletePhrase') })}</p>
        <p class="muted-text">{t('deletionCancelWithin30Days')}</p>
        {frozen && <p class="danger-text">{t('deletionFrozenPoints')}</p>}
        <ToggleTile label={t('keepCommentsAndPosts')} on={keep} onChange={setKeep} />
        {keep && <p class="small-muted">{t('keepContentDesc', { deactivated: t('accountDeactivated') })}</p>}
        <ToggleTile label={t('deletionForfeitPoints', { points: credits(overview?.points_total || 0) })} on={forfeit} onChange={setForfeit} disabled={frozen || !overview} />
        <div class="form-fields">
          <Field label="" value={phrase} onInput={setPhrase} placeholder={t('enterConfirmPhrase', { phrase: t('confirmDeletePhrase') })} />
          <Field label={t('verificationCode')} inputMode="numeric" maxLength={8} value={code} onInput={setCode} placeholder={t('enterCode')} autoComplete="one-time-code"
            trailing={<button type="button" class="send-code-btn" disabled={frozen} onClick={send}>{resendIn > 0 ? `${resendIn}s` : t('send')}</button>} />
        </div>
        <div class="form-actions end">
          <button class="pill-btn danger" disabled={!canSubmit} onClick={submit}>{busy ? <span class="spinner small light" /> : t('confirmDeactivate')}</button>
        </div>
      </div>
    </div>
  );
}
