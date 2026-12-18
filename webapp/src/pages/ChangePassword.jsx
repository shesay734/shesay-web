import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { toast } from '../ui.js';
import { humanCheck } from '../captcha.js';
import { Field } from '../components/Field.jsx';

// change_password_page.dart, with the same checks: an account with a
// password confirms the old one (human check + sign-in) before the change;
// one without sets a password directly.
// l10n: changePassword setPassword confirmChange
const markHasPassword = () => sb.from('profiles').update({ has_password: true }).eq('id', uid());

export default function ChangePassword() {
  const [loading, setLoading] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [oldPwd, setOld] = useState('');
  const [newPwd, setNew] = useState('');
  const [confirmPwd, setConfirm] = useState('');

  useEffect(() => {
    (async () => {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) { setLoading(false); return; }
      try {
        const { data } = await sb.rpc('get_my_private_profile');
        const row = Array.isArray(data) ? data[0] : data;
        // Only an account that set a password is asked for the old one;
        // one that never set one (Google, email code) just sets it.
        setHasPassword(row?.has_password === true);
      } catch (_) {}
      setLoading(false);
    })();
  }, []);

  const setPassword = async () => {
    if (!newPwd || newPwd.length < 6) { toast(t('passwordMin6Required')); return; }
    if (newPwd !== confirmPwd) { toast(t('passwordsNotMatch')); return; }
    const { error } = await sb.auth.updateUser({ password: newPwd });
    if (!error) {
      await markHasPassword();
      toast(t('passwordSetSuccess'));
      go('/account');
      return;
    }
    const msg = `${error.code || ''} ${error.message || ''}`;
    if (msg.includes('same_password')) {
      // The account already has a password: keep the profile flag in step
      // so the page asks for it from now on.
      try { await markHasPassword(); } catch (_) {}
      setHasPassword(true);
      toast(t('newPasswordSameAsOld'));
    } else if (/anonymous|email|phone/.test(msg)) toast(t('setFailedLoginFirst'));
    else toast(t('setFailedRetry'));
  };

  const changePassword = async () => {
    if (!oldPwd) { toast(t('enterOldPassword')); return; }
    if (!newPwd || newPwd.length < 6) { toast(t('newPasswordMin6')); return; }
    if (newPwd !== confirmPwd) { toast(t('newPasswordMismatch')); return; }
    const captchaToken = await humanCheck();
    if (!captchaToken) { toast(t('completeCaptcha')); return; }
    const { data: { user } } = await sb.auth.getUser();
    const email = user?.email;
    if (!email || email.startsWith('anon')) { toast(t('needLoginFirst')); return; }
    const check = await sb.auth.signInWithPassword({ email, password: oldPwd, options: { captchaToken } });
    if (check.error) { toast(t('oldPasswordWrongOrVerifyFailed')); return; }
    const { error } = await sb.auth.updateUser({ password: newPwd });
    if (!error) {
      await markHasPassword();
      toast(t('passwordChangeSuccess'));
      go('/account');
      return;
    }
    toast(`${error.code || ''} ${error.message || ''}`.includes('same_password') ? t('newPasswordSameAsOld2') : t('changeFailedRetry'));
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try { await (hasPassword ? changePassword() : setPassword()); } finally { setBusy(false); }
  };

  if (loading) return <div class="page-loading"><span class="spinner" /></div>;
  return (
    <div class="settings-page">
      <h1 class="page-title">{t(hasPassword ? 'changePassword' : 'setPassword')}</h1>
      <div class="form-fields">
        {hasPassword && <Field label={t('oldPassword')} password value={oldPwd} onInput={setOld} placeholder={t('oldPassword')} autoComplete="current-password" />}
        <Field label={t('password')} password value={newPwd} onInput={setNew} placeholder={t('newPasswordHint')} autoComplete="new-password" />
        <Field label={t('confirmPassword')} password value={confirmPwd} onInput={setConfirm} placeholder={t('reenterNewPassword')} autoComplete="new-password"
          onKeyDown={e => e.key === 'Enter' && submit()} />
      </div>
      <div class="form-actions end">
        <button class="pill-btn black" onClick={submit}>{t(hasPassword ? 'confirmChange' : 'setPassword')}</button>
      </div>
    </div>
  );
}
