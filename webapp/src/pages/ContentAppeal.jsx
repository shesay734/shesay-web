import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { toast } from '../ui.js';
import { submitModerationAppeal, moderationAppealError } from '../appeals.js';

// content_appeal_page.dart: the one appeal page for content, opened from a
// notice of content that failed moderation or was found in violation after a
// report. A moderation failure goes straight to manual review
// (appeal_moderation_failure); a report violation is appealed per part, or as
// a whole within its window (report_appeals). Ten days from the notice.
const VIOLATIONS = {
  advertising: 'reportCategoryAd', abuse: 'reportCategoryAbuse', sensational: 'reportCategorySensational',
  fabricated: 'reportCategoryFabricated', redirect: 'reportCategoryRedirect', links: 'reportCategoryLinks',
  gore: 'reportCategoryGore', csae: 'reportCategoryCsae', copyright: 'reportCategoryCopyright', other: 'reportCategoryOther',
};
// l10n: reportCategoryAd reportCategoryAbuse reportCategorySensational reportCategoryFabricated reportCategoryRedirect reportCategoryLinks reportCategoryGore reportCategoryCsae reportCategoryCopyright reportCategoryOther
const two = n => String(n).padStart(2, '0');
const stamp = d => (d ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}` : '—');
const stripImages = s => s.replace(/[!！]\s*\[[^\]]*\]\([^)]*\)/g, '').trim();

export default function ContentAppeal({ messageId }) {
  const [message, setMessage] = useState(null);
  const [missing, setMissing] = useState(false);
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sb.from('messages').select('id,created_at,post_id,action_type,action_payload').eq('id', messageId).eq('recipient_id', uid()).maybeSingle()
      .then(({ data }) => { if (!data) { setMissing(true); return; } setMessage(data); });
  }, [messageId]);
  const p = message?.action_payload || {};
  const contentType = p.content_type || 'post';
  const contentId = String(p.content_id ?? message?.post_id ?? '') || null;
  useEffect(() => {
    if (!contentId) return;
    sb.rpc('get_content_appeal_target', { target_content_type: contentType, target_content_id: contentId })
      .then(({ data }) => { if (data && typeof data === 'object') setTarget(data); });
  }, [contentId]);
  if (missing) return <p class="empty">{t('contentAppealUnavailable')}</p>;
  if (!message) return <div class="page-loading"><span class="spinner" /></div>;
  const expiresAt = p.appeal_expires_at ? new Date(p.appeal_expires_at) : new Date(new Date(message.created_at).getTime() + 10 * 86400000);
  const expired = !isNaN(expiresAt) && expiresAt <= new Date();
  const moderation = p.event !== 'report_violation';
  const partAppeal = Boolean(p.part_id);
  const quoted = stripImages(String((partAppeal ? p.quoted_content : null) ?? (target?.title || target?.content || p.quoted_content || p.content_title || '')));
  const violation = VIOLATIONS[p.violation_type] ? t(VIOLATIONS[p.violation_type]) : p.violation_label || (p.violation_type ? t('reportCategoryOther') : t('contentAppealUnspecified'));

  const markPending = () => sb.from('messages').update({ action_payload: { ...p, appeal_status: 'pending' } }).eq('id', message.id);
  const submit = async () => {
    if (expired || busy) return;
    const text = reason.trim();
    if (!contentId) { toast(t('contentAppealUnavailable')); return; }
    if (!text) { toast(t('contentAppealReasonRequired')); return; }
    setBusy(true);
    try {
      if (moderation) {
        const { error } = await submitModerationAppeal({ contentType, contentId, reason: text, messageId: message.id });
        if (error) { toast(moderationAppealError(error)); return; }
      } else {
        if (!partAppeal) {
          // Content already restored to listed can no longer be appealed.
          const { data: win, error: winError } = await sb.rpc('content_appeal_window', { target_content_id: contentId });
          const row = Array.isArray(win) ? win[0] : win;
          if (!winError && row?.can_appeal !== true) { toast(t('contentAppealUnavailable')); return; }
        }
        const row = { kind: 'appeal', content_type: contentType, content_id: contentId, appeal_reason: text, reporter_id: uid() };
        if (partAppeal) row.appeal_part_id = p.part_id;
        const { error } = await sb.from('report_appeals').insert(row);
        if (error) { toast(error.message || t('contentAppealFailed')); return; }
        await markPending();
      }
      toast(t('contentAppealSubmitted'));
      history.back();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="settings-page">
      <h1 class="page-title">{t('contentAppealTitle')}</h1>
      <div class="appeal-body">
        <p>{t('violationCategory')}：{violation}</p>
        <p class={expired ? 'danger-text' : ''}>{t('contentAppealDeadline')}：{stamp(isNaN(expiresAt) ? null : expiresAt)}</p>
        <h2>{t('contentAppealTarget')}</h2>
        <a class="appeal-target" href="#/drafts">{quoted || `${t('contentAppealTarget')} ${contentId || ''}`}</a>
        <label class="field-line appeal-reason">
          <span class="field-label">{t('contentAppealReason')}</span>
          <textarea rows={3} maxLength={500} value={reason} disabled={expired || busy} placeholder={t('contentAppealReasonRequired')} onInput={e => setReason(e.currentTarget.value)} />
        </label>
        <div class="form-actions end"><button class="pill-btn dark" disabled={expired || busy} onClick={submit}>{expired ? t('contentAppealExpired') : t('contentAppealSubmit')}</button></div>
      </div>
    </div>
  );
}
