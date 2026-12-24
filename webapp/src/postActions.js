import { t } from './i18n.js';
import { sb } from './sb.js';
import { toast } from './ui.js';
import { ask } from './components/dialogs.jsx';

// Asks, then moves the post with every follow-up to Drafts: the one delist
// step of the post page and the profile. True when it was delisted.
export async function confirmAndDelistPost(post) {
  const message = t(post.post_type === 'report' ? 'backToDraftsDesc' : 'backToDraftsDescPost');
  if (!(await ask({ title: t('backToDrafts'), message, confirmLabel: t('confirmReturn'), danger: true }))) return false;
  const { error } = await sb.rpc('delist_post_all', { target_post_id: post.id });
  if (error) { toast(t('opFailed')); return false; }
  return true;
}
