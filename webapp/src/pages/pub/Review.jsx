import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb } from '../../sb.js';
import { toast } from '../../ui.js';
import { hashQuery } from '../../router.js';
import { previewText } from '../../format.js';
import { signedUrl } from '../../cloud.js';

// publication_submission_review_page.dart (forum_submission_review_page.dart
// for forums): what waits for approval, each with Decline / Approve.
// l10n: publicationSubmissionReview postReview noPendingReviewContent noPendingReviewPosts untitledContent dailyPostLabel authorWithNickname anonymousUserLabel
// l10n: image webPaidContentNotice imageLoadFailedRefresh declineAction joinRequestApprove contentApproved contentRejected postApproved postRejected reviewFailedRetry reviewContentLoadFailed
export default function Review({ id }) {
  const forum = hashQuery().get('type') === 'forum';
  const [rows, setRows] = useState(null);
  const load = async () => {
    const { data, error } = forum
      ? await sb.rpc('get_forum_pending_submissions', { target_forum_id: id })
      : await sb.rpc('get_publication_pending_submissions', { target_publication_id: id });
    if (error) { toast(error.message || t('reviewContentLoadFailed')); setRows([]); return; }
    const list = [];
    for (const row of data || []) {
      let image = null;
      if (!forum) {
        try { const c = JSON.parse(row.content || ''); if (c && c.kind === 'image') image = c; } catch (_) { /* text submission */ }
        if (image) image.paid = image.bucket_id === 'paid-publication-media';
        if (image && !image.paid) image.url = image.public_url || (image.bucket_id && image.object_path ? await signedUrl(image.bucket_id, image.object_path).catch(() => '') : '');
      }
      list.push({ ...row, _image: image });
    }
    setRows(list);
  };
  useEffect(() => { load(); }, [id]);
  const review = async (row, approved) => {
    const { error } = await sb.rpc(forum ? 'review_forum_submission' : 'review_publication_submission', { target_post_id: row.id, approved });
    if (error) { toast(error.message || t('reviewFailedRetry')); return; }
    toast(t(forum ? (approved ? 'postApproved' : 'postRejected') : (approved ? 'contentApproved' : 'contentRejected')));
    load();
  };
  return (
    <div class="review-page">
      <h1 class="page-title">{t(forum ? 'postReview' : 'publicationSubmissionReview')}</h1>
      {!rows ? <div class="page-loading"><span class="spinner" /></div>
        : !rows.length ? <p class="empty">{t(forum ? 'noPendingReviewPosts' : 'noPendingReviewContent')}</p>
        : rows.map(row => (
          <div key={row.id} class="review-card">
            <div class="review-title">{row._image ? t('image') : String(row.title || '').trim() || t(forum ? 'dailyPostLabel' : 'untitledContent')}</div>
            <div class="review-author">{t('authorWithNickname', { name: row.author_nickname || t('anonymousUserLabel') })}</div>
            {row._image
              ? (row._image.url ? <img class="review-image" src={row._image.url} alt="" /> : <p>{t(row._image.paid ? 'webPaidContentNotice' : 'imageLoadFailedRefresh')}</p>)
              : <p class="review-text">{forum ? previewText(row.content || '') : row.content || ''}</p>}
            <div class="review-actions">
              <button class="outline-capsule" onClick={() => review(row, false)}>{t('declineAction')}</button>
              <button class="pill-btn black" onClick={() => review(row, true)}>{t('joinRequestApprove')}</button>
            </div>
          </div>
        ))}
    </div>
  );
}
