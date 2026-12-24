import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { Avatar } from '../components/Avatar.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { CloudPicker } from '../components/CloudPicker.jsx';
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
  const [color, setColor] = useState(null); // item 358: Profile color sheet text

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
  const pickImage = async urls => {
    const field = picking; setPicking(null);
    if (field === 'avatar_url') {
      const count = p.avatar_change_month === month ? Number(p.avatar_change_count || 0) : 0;
      if (count >= 10) { toast(t('avatarChangeLimit')); return; }
      await save({ avatar_url: urls[0], avatar_change_count: count + 1, avatar_change_month: month }, 'avatarUpdated');
    } else await save({ background_image_url: urls[0] }, 'backgroundUpdated');
  };
  const startAvatar = () => {
    if (p.avatar_change_month === month && Number(p.avatar_change_count || 0) >= 10) { toast(t('avatarChangeLimit')); return; }
    setPicking('avatar_url');
  };
  // Item 358 (as in the app): #RRGGBB tints the profile background's
  // gradient; empty goes back to the colour read from the picture.
  const colorValue = c => { const v = (c || '').trim().replace(/^#/, ''); return /^[0-9a-fA-F]{6}$/.test(v) ? `#${v.toUpperCase()}` : null; };
  const colorOk = color !== null && (color.trim() === '' || colorValue(color) !== null);
  const saveColor = async () => {
    if (!colorOk) return;
    const value = color.trim() === '' ? null : colorValue(color);
    setColor(null);
    await save({ profile_color: value }, 'profileColorUpdated');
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
      <button class="settings-row" onClick={() => setColor(p.profile_color || '')}>
        <span>{t('profileColor')}</span>
        <span class="row-end">{colorValue(p.profile_color) && <span class="color-dot" style={{ background: colorValue(p.profile_color) }} />}<Icon name="chevronRight" size={20} color="#9e9e9e" /></span>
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
      {color !== null && (
        <Sheet title={t('profileColor')} onClose={() => setColor(null)} onConfirm={saveColor} black confirmDisabled={!colorOk}>
          <div class="underline-with-end">
            <input class="underline-input" autoFocus maxLength={7} value={color} placeholder="#RRGGBB"
              onInput={e => { const v = e.currentTarget.value.replace(/[^#0-9a-fA-F]/g, ''); e.currentTarget.value = v; setColor(v); }} />
            <span class="color-dot" style={{ background: colorValue(color) || 'transparent' }} />
          </div>
        </Sheet>
      )}
      {picking && <CloudPicker onClose={() => setPicking(null)} onPick={pickImage} />}
    </div>
  );
}
