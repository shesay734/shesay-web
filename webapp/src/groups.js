import { sb, uid } from './sb.js';
import { t } from './i18n.js';
import { dateTime } from './format.js';
import { token } from './cloud.js';

// Shared by the group pages (tea_rooms_page.dart and its parts): the same
// calls, rules and wording as the app's groups.

export const list = value => (Array.isArray(value) ? value.filter(x => x && typeof x === 'object') : []);

// get_tea_room_info: the room, announcements, my role and the joined members
// with profiles (by joined_at), as the info and members pages load it.
export async function fetchInfo(roomId) {
  const { data, error } = await sb.rpc('get_tea_room_info', { p_room_id: roomId });
  if (error) throw error;
  return data && typeof data === 'object' ? data : {};
}

// AppAdmin: app admins act as the group owner (same permissions and pages).
export const isAppAdmin = role => role === 'admin' || role === 'super_admin';
export const actsAsOwner = (ownerId, myRole) => !!uid() && (String(ownerId || '') === uid() || isAppAdmin(myRole));

// What the info, members and manage pages need to know about me.
export function myStanding(bundle) {
  const room = bundle.room && typeof bundle.room === 'object' ? bundle.room : null;
  const members = list(bundle.members);
  const mine = members.find(m => String(m.user_id) === uid());
  const isOwner = actsAsOwner(room?.owner_id, bundle.my_role);
  const joined = !!mine || isOwner;
  return {
    room, members, isOwner, joined,
    manager: ['owner', 'admin'].includes(mine?.role) || isOwner,
    // A banned group is hidden from non-members (RLS returns no room).
    unavailable: !room && Object.keys(bundle).length > 0,
    applied: !joined && bundle.my_status === 'applied',
  };
}

// An announcement whose text did not pass its check is empty for everyone
// but its writer; empty ones are not listed.
export const announcementHasText = a => `${a.title || ''}${a.content || ''}`.trim() !== '';

export const shareLink = roomId => `https://shesayllc.com/tea-room.html?id=${encodeURIComponent(roomId)}`;
export const displayName = room => (room?.name || '').trim() || t('groupFallbackName');

// Pages that the app closes (Navigator.pop) go back the same way.
export function goBack(fallback = '#/') {
  if (history.length > 1) history.back();
  else location.hash = fallback.replace(/^#/, '');
}

// appRestrictionMessage (app_controls.dart), the parts groups meet: account
// and group-chat bans, and a chat mute.
// l10n: accountBannedPermanent accountBannedUntil chatBannedPermanent chatBannedUntil roomBanned
export function restrictionMessage(error) {
  const message = String(error?.message || error || '').toLowerCase();
  const when = raw => { const d = new Date(String(raw || '').toUpperCase()); return Number.isNaN(d.getTime()) ? null : dateTime(d); };
  if (message.includes('account is permanently banned')) return t('accountBannedPermanent');
  const account = /account is banned until (\S+)/.exec(message);
  if (account && when(account[1])) return t('accountBannedUntil', { date: when(account[1]) });
  if (message.includes('chat is permanently banned')) return t('chatBannedPermanent');
  const chat = /chat is banned until (\S+)/.exec(message);
  if (chat && when(chat[1])) return t('chatBannedUntil', { date: when(chat[1]) });
  if (message.includes('chat permission is temporarily restricted')) return t('roomBanned');
  return null;
}

// Item 348: a user banned from group/chat features (or the whole account)
// cannot create new groups either (_loadGroupFeatureRestrictionMessage).
export async function groupFeatureRestriction() {
  try {
    const { data } = await sb.rpc('get_my_restriction_status');
    if (!data || typeof data !== 'object') return null;
    const active = data.active === true;
    const until = raw => { const d = new Date(raw || ''); return Number.isNaN(d.getTime()) ? null : dateTime(d); };
    if (active && data.status === 'banned') {
      const end = until(data.status_until);
      return end ? t('accountBannedUntil', { date: end }) : t('accountBannedPermanent');
    }
    const chatBan = data.area_bans && typeof data.area_bans === 'object' ? data.area_bans.chat : null;
    if (chatBan && typeof chatBan === 'object') {
      const end = until(chatBan.until);
      return end ? t('chatBannedUntil', { date: end }) : t('chatBannedPermanent');
    }
    if (active && data.status_scope === 'chat') return t('roomBanned');
  } catch (_) { /* nothing known: go on */ }
  return null;
}

// tea_room_manage_page.dart _pickAvatar: the old group picture is removed
// from storage (and its small copy) when a new one is set.
const MEDIA = 'https://media.shesayllc.com';
const MEDIA_BUCKETS = new Set(['image-post', 'image-cover', 'image-comments', 'paid-publication-media', 'cloud-files', 'report-evidence']);
const THUMB_BUCKETS = new Set(['image-post', 'image-cover', 'image-comments']);
function objectFromUrl(url) {
  let rest;
  if (url.startsWith(`${MEDIA}/`)) rest = url.slice(MEDIA.length + 1);
  else { const m = /\/storage\/v1\/object\/(?:public|sign)\/(.+)$/.exec(url); if (!m) return null; rest = m[1]; }
  rest = rest.split('?')[0];
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const bucket = rest.slice(0, slash);
  if (!MEDIA_BUCKETS.has(bucket)) return null;
  let path;
  try { path = decodeURIComponent(rest.slice(slash + 1)); } catch (_) { return null; }
  return path ? { bucket, path } : null;
}
export async function removeOldMedia(url) {
  const old = objectFromUrl(String(url || ''));
  if (!old) return;
  const paths = [old.path];
  const cut = old.path.lastIndexOf('/');
  const name = old.path.slice(cut + 1);
  if (THUMB_BUCKETS.has(old.bucket) && !name.startsWith('thumb_')) paths.push(`${old.path.slice(0, cut + 1)}thumb_${name}`);
  try {
    await fetch(`${MEDIA}/api/delete`, { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ bucket: old.bucket, paths }) });
  } catch (_) { /* as in the app: a failed removal does not stop the change */ }
}
