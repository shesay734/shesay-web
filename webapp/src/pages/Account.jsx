import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { Avatar } from '../components/Avatar.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { ColorDot, ColorSheet } from '../components/ColorSheet.jsx';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { usePictures } from '../uploadNotice.js';
import { restrictionMessage } from '../restrictions.js';
import { reloadMe } from '../components/Sidebars.jsx';
import { Icon } from '../icons.jsx';
import { toast } from '../ui.js';

// account_management_page.dart: avatar, nickname and bio (tap to edit),
// profile background, email, change email, change password, login
// management, then Delete Account and Sign Out.
export default function Account() {
  const [p, setP] = useState(null);
  const [email, setEmail] = useState('');
  const [edit, setEdit] = useState(null); // { field, value }
  const [picking, setPicking] = useState(null); // 'avatar_url' | 'background_image_url'
  const [color, setColor] = useState(false); // item 358: the Profile color sheet

  const load = async () => {
    const [{ data }, priv] = await Promise.all([
      sb.from('profiles').select('id,nickname,avatar_url,bio,background_image_url,profile_color,avatar_change_count,avatar_change_month').eq('id', uid()).maybeSingle(),
      sb.rpc('get_my_private_profile'),
    ]);
    setP(data || {});
    const row = Array.isArray(priv.data) ? priv.data[0] : priv.data;
    setEmail(row?.email || (await sb.auth.getUser()).data.user?.email || '');
  };
  useEffect(() => { load(); }, []);
  if (!p) return <div class="page-loading"><span class="spinner" /></div>;

  const save = async (values, okKey) => {
    const { error } = await sb.from('profiles').update(values).eq('id', uid());
    if (error) { toast(t('modifyFailed')); return false; }
    toast(t(okKey)); await load(); reloadMe();
    return true;
  };
  const saveText = async () => {
    const value = edit.value.trim();
    if (edit.field === 'nickname' && ([...value].length < 2 || [...value].length > 30)) { toast(t('nicknameLengthInvalid')); return; }
    setEdit(null);
    await save({ [edit.field]: value }, edit.field === 'nickname' ? 'nicknameUpdated' : 'bioUpdated');
  };
  const month = new Date().toISOString().slice(0, 7);
  // Shown at once, saved when it is stored.
  const usePicture = async (field, url, more, okKey) => {
    const before = p[field];
    setP(now => ({ ...now, [field]: url }));
    const saved = await usePictures([url], {
      spot: field, done: t(okKey), failed: error => restrictionMessage(error) || t('modifyFailed'),
      save: async () => { const { error } = await sb.from('profiles').update({ [field]: url, ...more }).eq('id', uid()); if (error) throw error; },
    });
    if (saved) { load(); reloadMe(); } else setP(now => (now[field] === url ? { ...now, [field]: before } : now));
  };
  const pickImage = async ([{ url }]) => {
    const field = picking; setPicking(null);
    if (field === 'avatar_url') {
      const count = p.avatar_change_month === month ? Number(p.avatar_change_count || 0) : 0;
      if (count >= 10) { toast(t('avatarChangeLimit')); return; }
      await usePicture('avatar_url', url, { avatar_change_count: count + 1, avatar_change_month: month }, 'avatarUpdated');
    } else await usePicture('background_image_url', url, {}, 'backgroundUpdated');
  };
  const startAvatar = () => {
    if (p.avatar_change_month === month && Number(p.avatar_change_count || 0) >= 10) { toast(t('avatarChangeLimit')); return; }
    setPicking('avatar_url');
  };
  const signOut = async () => { await sb.auth.signOut({ scope: 'local' }); };
  // l10n: nicknameLengthHint bioHint editNickname editProfileBio

  return (
    <div class="settings-page account-page">
      <h1 class="page-title">{t('accountManagement')}</h1>
      <p class="settings-desc">{t('accountInfoDesc')}</p>
      <div class="account-head">
        <button class="avatar-edit" onClick={startAvatar}><Avatar url={p.avatar_url} size={60} /><span class="edit-badge"><Icon name="edit" size={14} color="#000" /></span></button>
        <button class="account-line" onClick={() => setEdit({ field: 'nickname', value: p.nickname || '' })}>
          <span class="account-nick">{p.nickname || t('unset')}</span><span class="edit-badge inline"><Icon name="edit" size={14} color="#000" /></span>
        </button>
        <button class="account-line" onClick={() => setEdit({ field: 'bio', value: p.bio || '' })}>
          <span class="account-bio">{p.bio || t('authorNoBio')}</span><span class="edit-badge inline"><Icon name="edit" size={14} color="#000" /></span>
        </button>
      </div>
      <button class="settings-row" onClick={() => setPicking('background_image_url')}><span>{t('profileBackground')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></button>
      <button class="settings-row" onClick={() => setColor(true)}>
        <span>{t('profileColor')}</span>
        <span class="row-end"><ColorDot value={p.profile_color} /><Icon name="chevronRight" size={20} color="#9e9e9e" /></span>
      </button>
      <div class="settings-row" ><span>{t('email')}</span><span class="muted">{email}</span></div>
      <a class="settings-row" href="#/account/email"><span>{t('changeEmail')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href="#/account/password"><span>{t('changePassword')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href="#/account/bind"><span>{t('thirdPartyBind')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href="#/account/devices"><span>{t('loginManagement')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <a class="settings-row" href="#/account/delete"><span>{t('deleteAccount')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
      <button class="settings-row" onClick={signOut}><span>{t('logout')}</span></button>
      {edit && (
        <Sheet title={t(edit.field === 'nickname' ? 'editNickname' : 'editProfileBio')} onClose={() => setEdit(null)} onConfirm={saveText}>
          <input class="underline-input" autoFocus maxLength={edit.field === 'nickname' ? 30 : 200} value={edit.value}
            placeholder={t(edit.field === 'nickname' ? 'nicknameLengthHint' : 'bioHint')} onInput={e => setEdit({ ...edit, value: e.currentTarget.value })} />
        </Sheet>
      )}
      {color && <ColorSheet title={t('profileColor')} current={p.profile_color} onClose={() => setColor(false)} onSave={value => save({ profile_color: value }, 'profileColorUpdated')} />}
      {picking && <CloudPicker only="images" max={1} onClose={() => setPicking(null)} onPick={pickImage} />}
    </div>
  );
}
