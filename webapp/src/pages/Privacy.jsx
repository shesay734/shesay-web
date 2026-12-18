import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { toast } from '../ui.js';
import { ToggleTile } from '../components/Toggle.jsx';

// privacy_settings_page.dart: who can see your comments, and whose replies
// notify you. The web page has no Back step, so each choice saves at once.
export default function Privacy() {
  const [values, setValues] = useState(null);
  useEffect(() => {
    sb.from('profiles').select('comment_visibility,reply_notifications').eq('id', uid()).maybeSingle()
      .then(({ data }) => setValues({ comment_visibility: data?.comment_visibility || 'everyone', reply_notifications: data?.reply_notifications || 'everyone' }));
  }, []);
  if (!values) return <div class="page-loading"><span class="spinner" /></div>;
  const pick = async (field, value) => {
    if (values[field] === value) return;
    const before = values;
    setValues({ ...values, [field]: value });
    const { error } = await sb.from('profiles').update({ [field]: value }).eq('id', uid());
    if (error) { setValues(before); toast(t('opFailed')); } else toast(t('privacyUpdated'));
  };
  const group = (title, field) => (
    <section class="settings-group">
      <h2>{title}</h2>
      {[['anyone', 'everyone'], ['peopleYouFollow', 'followers'], ['nobody', 'none']].map(([label, value]) => (
        <ToggleTile key={value} label={t(label)} on={values[field] === value} onChange={on => on && pick(field, value)} />
      ))}
    </section>
  );
  // l10n: anyone peopleYouFollow nobody
  return (
    <div class="settings-page">
      <h1 class="page-title">{t('privacySettings')}</h1>
      {group(t('whoCanSeeComments'), 'comment_visibility')}
      {group(t('replyNotificationsFrom'), 'reply_notifications')}
    </div>
  );
}
