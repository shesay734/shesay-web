import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { sheet } from './dialogs.jsx';
import { PendingUpload } from '../pendingUploads.js';
import {
  uploadImage, uploadFile, share, shareUrl, publicUrl, newImagePath, newVideoPath, newFilePath, newShareToken, cloudError, sha256Of, findDuplicate,
  rememberSha, isImageFile, isVideoName, isPlayableVideoName, COMPRESSED_IMAGE_BYTES, MAX_IMAGE_BYTES, MAX_FILE_BYTES,
} from '../cloud.js';

// The app's Cloud Service upload steps (media_library_page.dart _startImages
// / _startVideos / _startFiles), shared by the Cloud Service page and the
// picker:
// 1. "Auto-compress images?" once for the photos: Compress makes each one of
//    1 MB or more a JPEG under 1 MB, Original keeps them (20 MB limit);
//    closing the dialog uploads no photos.
// 2. "This content already exists in Cloud Service. Continue uploading?"
//    for each file the user already has (same SHA-256): Cancel skips it,
//    Continue uploads it, "Click to jump to duplicate file" skips it and
//    shows the folder holding it (onJump).
// 3. Size and free-space checks. From then on every file has its address and
//    can be used (onStarted) while they are sent one after another; the hash
//    is remembered on each stored file so its next upload is caught.
// Videos: the app also asks "Auto-compress videos?", but a browser can't
// re-encode a video, so the website uploads the original without asking.

const askDuplicate = () => sheet(done => (
  <div class="sheet-backdrop" onClick={() => done('cancel')}>
    <div class="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <h3 class="sheet-title">{t('cloudDuplicateTitle')}</h3>
      <div class="sheet-body"><button class="link-purple" onClick={() => done('jump')}>{t('cloudDuplicateJump')}</button></div>
      <div class="sheet-actions">
        <button class="sheet-cancel" onClick={() => done('cancel')}>{t('cancel')}</button>
        <button class="sheet-confirm" onClick={() => done('continue')}>{t('cloudDuplicateContinue')}</button>
      </div>
    </div>
  </div>
));

const askCompress = () => sheet(done => (
  <div class="sheet-backdrop" onClick={() => done(null)}>
    <div class="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <h3 class="sheet-title">{t('autoCompressTitle')}</h3>
      <div class="sheet-body"><p class="sheet-text">{t('autoCompressBody')}</p></div>
      <div class="sheet-actions">
        <button class="sheet-cancel" onClick={() => done(false)}>{t('originalAction')}</button>
        <button class="sheet-confirm" onClick={() => done(true)}>{t('compressAction')}</button>
      </div>
    </div>
  </div>
));

// The new files of `list`, each with its hash.
async function newOnes(list, onJump) {
  const keep = [];
  const hashes = await Promise.all(list.map(sha256Of));
  for (const [i, file] of list.entries()) {
    const existing = await findDuplicate(hashes[i]).catch(() => null);
    const choice = existing ? await askDuplicate() : 'continue';
    if (choice === 'jump') onJump?.(existing.folder_id || null);
    if (choice === 'continue') keep.push({ file, sha: hashes[i] });
  }
  return keep;
}

const remembering = (sha, sent) => sent.then(row => { rememberSha(row, sha); return row; });
const common = (file, folderId) => ({ name: file.name || '', size: file.size, folderId });

function photoUpload({ file, sha }, compress, folderId) {
  const path = newImagePath(file, compress);
  return new PendingUpload({
    ...common(file, folderId), kind: 'photo', url: publicUrl('image-post', path), preview: URL.createObjectURL(file),
    send: again => remembering(sha, uploadImage(file, { path, compress, again, folderId })),
  });
}
function videoUpload({ file, sha }, folderId) {
  const path = newVideoPath(file.name);
  return new PendingUpload({
    ...common(file, folderId), kind: 'video', url: publicUrl('image-post', path), preview: URL.createObjectURL(file),
    send: again => remembering(sha, uploadFile(file, { path, again, folderId })),
  });
}
function fileUpload({ file, sha }, folderId) {
  const path = newFilePath(file.name || 'file'), token = newShareToken();
  const upload = new PendingUpload({
    ...common(file, folderId), kind: 'file', url: shareUrl(token),
    send: async again => {
      upload.row ||= await remembering(sha, uploadFile(file, { path, again, folderId }));
      if (upload.inserted) await share([upload.row.id], [], { token, forText: true });
      return upload.row;
    },
  });
  upload.shareToken = token;
  return upload;
}

// Resolves when everything was sent.
export async function uploadPicked(list, { folder = null, freeBytes = Infinity, onJump, onStarted } = {}) {
  const images = list.filter(isImageFile);
  const videos = list.filter(f => !images.includes(f) && isVideoName(f.name));
  const others = list.filter(f => !images.includes(f) && !videos.includes(f));
  const started = [];
  let room = freeBytes;
  const fits = (sizes, largest) => {
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const problem = sizes.some(size => size > largest) ? 'cloudFileTooLarge' : total > room ? 'cloudStorageFull' : null;
    if (problem) toast(t(problem)); else room -= total;
    return !problem;
  };
  const start = uploads => { started.push(...uploads); if (uploads.length) onStarted?.(uploads); };
  if (images.length) {
    const compress = await askCompress();
    if (compress !== null) {
      const keep = await newOnes(images, onJump);
      const sizes = keep.map(k => (compress ? Math.min(k.file.size, COMPRESSED_IMAGE_BYTES) : k.file.size));
      if (fits(sizes, MAX_IMAGE_BYTES)) start(keep.map(k => photoUpload(k, compress, folder)));
    }
  }
  const playable = videos.filter(f => isPlayableVideoName(f.name));
  if (playable.length < videos.length) toast(t('cloudVideoFormatNotSupported'));
  if (others.length || playable.length) {
    const keep = await newOnes([...others, ...playable], onJump);
    if (fits(keep.map(k => k.file.size), MAX_FILE_BYTES)) start(keep.map(k => (others.includes(k.file) ? fileUpload : videoUpload)(k, folder)));
  }
  // Marked as on their way at once, then sent one after another.
  let before = Promise.resolve(), error = null;
  for (const upload of started) {
    const send = upload.send, turn = before;
    let waiting = true;
    upload.send = async again => { if (waiting) { await turn; waiting = false; } return send(again); };
    before = upload.store().catch(e => { error ||= e; });
  }
  await before;
  if (error) toast(t(cloudError(error)));
}
