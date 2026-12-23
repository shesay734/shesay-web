import { t } from './i18n.js';
import { sb } from './sb.js';

// content_appeal_page.dart submitModerationAppeal / moderationAppealError:
// content that failed moderation goes to manual review. An empty reason is
// accepted only for seed accounts (one-click appeal).
export const submitModerationAppeal = ({ contentType, contentId, reason = '', messageId = null }) =>
  sb.rpc('appeal_moderation_failure', { p_content_type: contentType, p_content_id: contentId, p_reason: reason, p_message_id: messageId });

export function moderationAppealError(error) {
  const message = error?.message || '';
  if (message.includes('appeal reason required')) return t('contentAppealReasonRequired');
  if (message.includes('appeal unavailable') || message.includes('appeal period has ended')) return t('contentAppealUnavailable');
  return t('contentAppealFailed');
}
