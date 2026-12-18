import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { go } from '../router.js';
import { toast } from '../ui.js';
import { humanCheck } from '../captcha.js';
import { sendCode, hasHumanPass, otpErrorText, OtpError } from '../otp.js';
import { Field } from '../components/Field.jsx';

// change_email_page.dart, with the same checks: a code to the new address
// (human check unless this browser holds a human pass, 60 s resend
// cooldown), the 8-digit code verified, then the address saved.
export default function ChangeEmail() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => clearInterval(timer.current), []);

  const startCooldown = (seconds = 60) => {
    clearInterval(timer.current);
    setResendIn(seconds);
    timer.current = setInterval(() => setResendIn(s => {
      if (s <= 1) { clearInterval(timer.current); return 0; }
      return s - 1;
    }), 1000);
  };

  const sendOtp = async () => {
    const value = email.trim();
    if (!value || !value.includes('@')) { toast(t('invalidEmail')); return; }
    let captchaToken = null;
    if (!hasHumanPass()) {
      captchaToken = await humanCheck();
      if (!captchaToken) return;
    }
    setLoading(true);
    try {
      await sendCode({ email: value, purpose: 'change_email', captchaToken });
      setCodeSent(true);
      startCooldown();
      toast(t('codeSentToEmail'));
    } catch (e) {
      if (e instanceof OtpError && e.retryAfter) startCooldown(e.retryAfter);
      toast(otpErrorText(e));
    }
    setLoading(false);
  };

  const verify = async () => {
    if (loading) return;
    const value = email.trim();
    const token = code.trim();
    if (!value || !token) { toast(t('emailAndCodeRequired')); return; }
    if (token.length !== 8) { toast(t('enter8DigitCode')); return; }
    setLoading(true);
    try {
      const checked = await sb.auth.verifyOtp({ email: value, token, type: 'email_change' });
      if (checked.error) { toast(t('codeExpiredOrWrong')); return; }
      const { data: { session } } = await sb.auth.getSession();
      const id = session?.user?.id;
      if (!id) return;
      try {
        const res = await fetch('https://api.shesayllc.com/functions/v1/fusion-auth', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: 'sb_publishable_JsggCmnvB1Q50l5z2W11Uw_AfKLxCx7',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: 'changeEmail', userId: id, email: value }),
        });
        if (res.status !== 200) {
          const body = await res.json().catch(() => ({}));
          toast(t('bindFailedWithError', { error: body.error ?? res.status }));
          return;
        }
        await sb.from('profiles').update({ email: value }).eq('id', id);
        try { await sb.auth.refreshSession(); } catch (_) {}
        toast(t('bindSuccess'));
        go('/account');
      } catch (_) {
        toast(t('bindFailed'));
      }
    } finally {
      setLoading(false);
    }
  };

  const onSend = () => {
    if (loading) return;
    if (resendIn > 0) { toast(t('otpCooldown', { seconds: resendIn })); return; }
    sendOtp();
  };

  return (
    <div class="settings-page">
      <h1 class="page-title">{t('changeEmail')}</h1>
      <div class="form-fields">
        <Field label={t('newEmail')} type="email" maxLength={35} value={email} onInput={setEmail} placeholder={t('enterNewEmail')} autoComplete="email" />
        <Field label={t('verificationCode')} inputMode="numeric" maxLength={8} value={code} onInput={setCode} placeholder={t('enter8DigitCode')}
          autoComplete="one-time-code" onKeyDown={e => e.key === 'Enter' && verify()}
          trailing={<button type="button" class="send-code-btn" onClick={onSend}>
            {loading && !codeSent ? <span class="spinner small" /> : resendIn > 0 ? `${resendIn}s` : t('send')}
          </button>} />
      </div>
      <div class="form-actions">
        <button class="pill-btn block" onClick={verify}>{loading && codeSent ? <span class="spinner small light" /> : t('submitAction')}</button>
      </div>
    </div>
  );
}
