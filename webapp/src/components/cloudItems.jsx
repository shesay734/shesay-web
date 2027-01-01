import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';
import { currentUrl } from '../media.js';
import { onUploads } from '../pendingUploads.js';
import { isImage, fileName, formatBytes, dayOf, thumbOf, PAID_BUCKET } from '../cloud.js';

// What the Cloud Service page and the insert sheet show alike.
// l10n: cloudFolderShared drafts cloudFolderImages cloudFolderVideos cloudFolderDocuments cloudFolderOther report daily novel publication
const SYSTEM = { shared: 'cloudFolderShared', drafts: 'drafts', images: 'cloudFolderImages', videos: 'cloudFolderVideos', documents: 'cloudFolderDocuments', other: 'cloudFolderOther', 'drafts:report': 'report', 'drafts:daily': 'daily', 'drafts:novel': 'novel', 'drafts:publication': 'publication' };
export const folderName = f => (SYSTEM[f.system_key] ? t(SYSTEM[f.system_key]) : f.name || '');
// l10n: cloudTabPhotos cloudTabDocuments cloudTabAll
export const CLOUD_TABS = ['cloudTabPhotos', 'cloudTabDocuments', 'cloudTabAll'];
export const isCloudMedia = f => isImage(f) || f.kind === 'video';
export const isUsed = f => (f.__usage || []).length > 0;

// Draws again when an upload starts, ends or fails.
export function useUploads() {
  const [, redraw] = useState(0);
  useEffect(() => onUploads(() => redraw(n => n + 1)), []);
}

const locked = f => f.bucket_id === PAID_BUCKET;
function Thumb({ file }) {
  const url = file.public_url;
  return file.kind === 'video'
    ? <video src={`${currentUrl(url)}#t=0.1`} preload="metadata" muted playsInline />
    : <img src={currentUrl(url) !== url ? currentUrl(url) : thumbOf(file)} alt="" loading="lazy" draggable={false}
        onError={e => { if (e.currentTarget.src !== url) e.currentTarget.src = url; }} />;
}

// A photo or video in the grid; `children`: its selection mark.
export const CloudTile = ({ file, children, class: cls = '', ...rest }) => (
  <div class={`cloud-tile ${cls}`} {...rest}>
    {locked(file) ? <Icon name="lock" size={30} color="#000" /> : <Thumb file={file} />}
    {!locked(file) && file.kind === 'video' && <span class="cloud-play" />}
    {file.compliance === 'noncompliant' && <span class="violation-mark inside">!</span>}
    {isUsed(file) && <span class="cloud-tile-used"><Icon name="check" size={22} color="#bb69fb" /></span>}
    {children}
  </div>
);

// CloudFileRow: a 36px thumbnail (images, videos) or the file icon at the
// left, the name with "size · date" at the right.
export const CloudRow = ({ file, children, class: cls = '', ...rest }) => (
  <div class={`cloud-row ${cls}`} {...rest}>
    {isCloudMedia(file) && !locked(file) && file.public_url
      ? <span class="cloud-row-thumb"><Thumb file={file} /></span>
      : <span class="cloud-row-icon"><Icon name={locked(file) ? 'lock' : 'file'} size={30} color="#000" /></span>}
    <span class="cloud-row-text">
      <span class="cloud-row-name">{fileName(file)}</span>
      <span class="cloud-row-meta">{[formatBytes(file.size_bytes), file.created_at && dayOf(file.created_at)].filter(Boolean).join(' · ')}</span>
    </span>
    {file.compliance === 'noncompliant' && <span class="violation-mark">!</span>}
    {isUsed(file) && <span class="cloud-row-used"><Icon name="check" size={20} color="#bb69fb" /></span>}
    {children}
  </div>
);

// Still on its way: the picked file itself with "Uploading" on it.
export const UploadTile = ({ upload, children, ...rest }) => (
  <div class="cloud-tile uploading" {...rest}>
    {upload.kind === 'video' ? <video src={`${upload.preview}#t=0.1`} preload="metadata" muted playsInline /> : <img src={upload.preview} alt="" draggable={false} />}
    <span class="cloud-uploading">{t('uploadingMask')}</span>
    {children}
  </div>
);
export const UploadRow = ({ upload, children, ...rest }) => (
  <div class="cloud-row" {...rest}>
    <span class="cloud-row-icon"><Icon name="file" size={30} color="#000" /></span>
    <span class="cloud-row-text">
      <span class="cloud-row-name">{upload.name}</span>
      <span class="cloud-row-meta">{formatBytes(upload.size)} · <b class="cloud-uploading-text">{t('uploadingMask')}</b></span>
    </span>
    {children}
  </div>
);
