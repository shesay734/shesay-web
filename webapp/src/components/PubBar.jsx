import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { setBookmark, shareLink } from '../publication.js';
import { openReport } from '../pages/Report.jsx';
import { FabBar } from './FabBar.jsx';

// The readers' FAB menu (novel_reader_page / publication_report_page /
// forum_reader_page / publication_gallery_page): upper row Edit (managers
// and contributors), Report violation and the page's own extras; the
// primary row the page's reader actions (Table of Contents, Overview),
// Create (contributors), Add/Remove bookmark and Share.
// l10n: editAction reportViolation galleryCreate addBookmark removeBookmark share bookmarkAdded bookmarkRemoved publicationLinkCopied opFailed
export function PubBar({ pub, bookmarked: initial, canManage, canSubmit, onCreate, before = [], upperExtra = [], upperFirst = [] }) {
  const [bookmarked, setBookmarked] = useState(!!initial);
  const toggle = async () => {
    const next = !bookmarked;
    setBookmarked(next);
    toast(t(next ? 'bookmarkAdded' : 'bookmarkRemoved'));
    if (!(await setBookmark(pub.id, next))) { setBookmarked(!next); toast(t('opFailed')); }
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(shareLink(pub.id)); toast(t('publicationLinkCopied')); } catch (_) { toast(t('opFailed')); }
  };
  return (
    <FabBar
      upper={[
        ...upperFirst,
        (canManage || canSubmit) && { label: t('editAction'), href: `#/publication/${encodeURIComponent(pub.id)}/manage` },
        { label: t('reportViolation'), onClick: () => openReport('publication', pub.id, pub.title) },
        ...upperExtra,
      ]}
      primary={[
        ...before,
        canSubmit && { label: t('galleryCreate'), onClick: onCreate },
        { label: t(bookmarked ? 'removeBookmark' : 'addBookmark'), onClick: toggle },
        { label: t('share'), onClick: share },
      ]}
    />
  );
}
