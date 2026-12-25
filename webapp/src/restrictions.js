import { t } from './i18n.js';
import { dateTime } from './format.js';

// l10n: accountBannedUntil accountBannedPermanent commentsBannedUntil commentsBannedPermanent
// l10n: postingBannedUntil postingBannedPermanent chatBannedUntil chatBannedPermanent
// l10n: mutedNoComments mutedNoPosts mutedNoPublications roomBanned
const BANS = { account: 'accountBanned', commenting: 'commentsBanned', posting: 'postingBanned', chat: 'chatBanned' };
const MUTES = {
  'comment and reply': 'mutedNoComments', 'post and report': 'mutedNoPosts', publication: 'mutedNoPublications', chat: 'roomBanned',
};

// The bans and mutes of appRestrictionMessage (app_controls.dart); null for
// any other error, so a page keeps its own wording.
export function restrictionMessage(error) {
  const message = String(error?.message || error || '').toLowerCase();
  for (const [what, key] of Object.entries(BANS)) {
    if (message.includes(`${what} is permanently banned`)) return t(`${key}Permanent`);
    const until = new RegExp(`${what} is banned until ([^\\s,]+)`).exec(message);
    const end = new Date(until?.[1].toUpperCase() || '');
    if (!Number.isNaN(end.getTime())) return t(`${key}Until`, { date: dateTime(end) });
  }
  const mute = Object.keys(MUTES).find(what => message.includes(`${what} permission is temporarily restricted`));
  return mute ? t(MUTES[mute]) : null;
}
