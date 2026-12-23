import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { sheet } from './dialogs.jsx';
import { uploadAny, cloudError, sha256Of, findDuplicate, rememberSha, isImageFile, MAX_IMAGE_BYTES, MAX_FILE_BYTES } from '../cloud.js';

// The app's Cloud Service upload steps (media_library_page.dart
// _uploadImageBytes / _uploadVideos / _uploadPlainFiles), shared by the
// Cloud Service page and the pickers:
// 1. "This content already exists in Cloud Service. Continue uploading?"
//    for each file the user already has (same SHA-256): Cancel skips it,
//    Continue uploads it, "Click to jump to duplicate file" skips it and
//    shows the folder holding it (onJump).
// 2. "Auto-compress images?" once for the photos: Compress makes each one
//    of 1 MB or more a JPEG under 1 MB, Original keeps them (20 MB limit);
//    closing the dialog uploads no photos.
// 3. Size and free-space checks, then the upload; the hash is remembered on
//    each new file so the next upload of it is caught.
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

// Returns the stored file rows. onBusy(true) once the questions are done.
export async function uploadPicked(list, { folder = null, freeBytes = Infinity, onJump, onBusy } = {}) {
  const images = list.filter(isImageFile);
  const others = list.filter(f => !images.includes(f));
  if (others.some(f => f.size > MAX_FILE_BYTES)) { toast(t('cloudFileTooLarge')); return []; }
  const keep = [];
  for (const file of [...images, ...others]) {
    const sha = await sha256Of(file);
    const existing = await findDuplicate(sha).catch(() => null);
    if (existing) {
      const choice = await askDuplicate();
      if (choice === 'jump') { onJump?.(existing.folder_id || null); continue; }
      if (choice !== 'continue') continue;
    }
    keep.push({ file, sha });
  }
  let photos = keep.filter(k => images.includes(k.file));
  const rest = keep.filter(k => !images.includes(k.file));
  let compress = false;
  if (photos.length) {
    const answer = await askCompress();
    if (answer === null) photos = [];
    else if (!answer && photos.some(k => k.file.size > MAX_IMAGE_BYTES)) { toast(t('cloudFileTooLarge')); photos = []; }
    else compress = answer;
  }
  if (rest.length && rest.reduce((sum, k) => sum + k.file.size, 0) > freeBytes) { toast(t('cloudStorageFull')); return []; }
  const work = [...photos, ...rest];
  if (!work.length) return [];
  onBusy?.(true);
  const stored = [];
  let error = null;
  for (const { file, sha } of work) {
    try {
      const row = await uploadAny(file, folder, { compress: compress && images.includes(file) });
      if (row) { stored.push(row); rememberSha(row, sha); }
    } catch (e) { error = error || e; }
  }
  if (error) toast(t(cloudError(error)));
  return stored;
}

