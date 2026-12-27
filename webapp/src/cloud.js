import { sb, uid } from './sb.js';

// cloud_storage.dart, the parts the web uses. Images go to the media Worker
// as they are (the server never alters them); the browser makes the
// thumbnail, like the app.
export const MEDIA = 'https://media.shesayllc.com';
export const PAID_BUCKET = 'paid-publication-media';
export const THUMB_BUCKETS = new Set(['image-post', 'image-cover', 'image-comments']);
export const thumbPath = path => { const i = path.lastIndexOf('/'); return i < 0 ? `thumb_${path}` : `${path.slice(0, i + 1)}thumb_${path.slice(i + 1)}`; };
export const isImage = f => (f.kind || 'image') === 'image';
export const fileName = f => (f.file_name || f.name || '').trim() || String(f.object_path || '').split('/').pop();
export const formatBytes = bytes => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Number(bytes) || 0, u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${u === 0 || v >= 100 || v === Math.round(v) ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
};
export const thumbOf = f => (THUMB_BUCKETS.has(f.bucket_id) && f.object_path ? `${MEDIA}/${f.bucket_id}/${thumbPath(f.object_path).split('/').map(encodeURIComponent).join('/')}` : f.public_url);

// 2027-01-24, in the reader's own time.
export const dayOf = value => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export async function loadCloud() {
  const { data, error } = await sb.rpc('get_cloud_storage');
  if (error) throw error;
  if (!(await releaseFreedImages(data))) return data;
  const { data: fresh } = await sb.rpc('get_cloud_storage');
  return fresh || data;
}

// _releaseFreedImages: the last split of a gallery clears its prices, but its
// paid images are still in private storage, where nothing can use them.
async function releaseFreedImages(data) {
  let moved = false;
  for (const f of data?.files || []) {
    if (f.bucket_id !== PAID_BUCKET || f.is_paid !== false || f.publication_id != null || f.owner_id !== uid()) continue;
    const { data: done } = await sb.functions.invoke('prepare-media-paid-state', { body: { media_id: f.id, should_be_paid: false } });
    moved = moved || done?.prepared === true;
  }
  return moved;
}

export async function token() {
  const { data } = await sb.auth.getSession();
  return data.session?.access_token;
}

export async function put(bucket, path, body, type, headers = {}, upsert = false) {
  const res = await fetch(`${MEDIA}/api/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}${upsert ? '?upsert=1' : ''}`, {
    method: 'PUT', body, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': type, ...headers },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Upload failed');
  return json;
}

// ≤ 1080 px wide, JPEG within 700 KB: quality first, then smaller.
async function makeThumbnail(file) {
  const bitmap = await createImageBitmap(file);
  let width = Math.min(bitmap.width, 1080), height = Math.round(bitmap.height * width / bitmap.width);
  const canvas = document.createElement('canvas');
  for (;;) {
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    let blob = null;
    for (const q of [0.8, 0.7, 0.6, 0.5]) {
      blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= 700 * 1024) return blob;
    }
    if (width <= 320) return blob;
    width = Math.round(width * 0.8); height = Math.round(height * 0.8);
  }
}

// prepareImageForUpload with compress: a photo of 1 MB or more becomes a
// JPEG under 1 MB (quality from 85% down to 50%, then 0.8 times smaller,
// on white); smaller photos and "Original" keep the file as it is.
export const COMPRESSED_IMAGE_BYTES = 1024 * 1024;
export async function compressImage(file) {
  if (file.size < COMPRESSED_IMAGE_BYTES) return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch (_) { return file; }
  let width = bitmap.width, height = bitmap.height;
  const canvas = document.createElement('canvas');
  for (;;) {
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    let blob = null;
    for (let q = 85; q >= 50; q -= 10) {
      blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q / 100));
      if (blob && blob.size < COMPRESSED_IMAGE_BYTES) break;
    }
    if (width <= 320 || (blob && blob.size < COMPRESSED_IMAGE_BYTES)) {
      if (!blob) return file;
      const name = (file.name || 'image').replace(/\.[^.]*$/, '') + '.jpg';
      return new File([blob], name, { type: 'image/jpeg' });
    }
    width = Math.round(width * 0.8); height = Math.round(height * 0.8);
  }
}

// The duplicate check: the SHA-256 of the picked file, the user's files
// with the same one, and remembering it on the new file.
export async function sha256Of(file) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (_) { return null; }
}
export async function findDuplicate(sha) {
  if (!sha) return null;
  const { data, error } = await sb.rpc('find_my_cloud_duplicates', { p_sha256: sha });
  return error || !data?.length ? null : data[0];
}
export const rememberSha = (file, sha) => {
  if (!sha || !file?.id) return;
  sb.rpc('set_my_cloud_file_sha256', { p_media_id: file.id, p_sha256: sha }).then(() => {}, () => {});
};
// The Media tab's order (CloudStorage.reorderFiles).
export async function reorderFiles(ids) {
  const { error } = await sb.rpc('reorder_cloud_files', { p_file_ids: ids });
  if (error) throw error;
}

export async function uploadImage(file, folderId) {
  const ext = ({ 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[file.type] || 'jpg';
  const path = `library_${uid()}_${Date.now()}.${ext}`;
  const body = await put('image-post', path, file, file.type || 'image/jpeg', {
    'x-file-name': encodeURIComponent(file.name || ''), ...(folderId ? { 'x-folder-id': folderId } : {}),
  });
  try { await put('image-post', thumbPath(path), await makeThumbnail(file), 'image/jpeg', {}, true); } catch (_) { /* maintenance backfills it */ }
  return body.file;
}

export async function createFolder(name, parentId) {
  const { data, error } = await sb.rpc('create_cloud_folder', { p_name: name, p_parent_id: parentId || null });
  if (error) throw error;
  return data;
}

export async function deleteItems(fileIds, folderIds) {
  const { data, error } = await sb.rpc('delete_cloud_items', { p_file_ids: fileIds, p_folder_ids: folderIds });
  if (error) throw error;
  const byBucket = {};
  for (const o of data?.removed || []) {
    (byBucket[o.bucket] ||= []).push(o.path);
    if (THUMB_BUCKETS.has(o.bucket) || o.bucket === PAID_BUCKET) byBucket[o.bucket].push(thumbPath(o.path));
  }
  for (const [bucket, paths] of Object.entries(byBucket)) {
    fetch(`${MEDIA}/api/delete`, { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ bucket, paths }) }).catch(() => {});
  }
  return Number(data?.failed || 0);
}

// l10n: cloudStorageFull cloudFileTooLarge cloudVideoFormatNotSupported operationFailedRetry
export function cloudError(error) {
  const m = String(error?.message || '');
  if (m.includes('Not enough cloud storage')) return 'cloudStorageFull';
  if (m.includes('too large')) return 'cloudFileTooLarge';
  if (m.includes('video format')) return 'cloudVideoFormatNotSupported';
  return 'operationFailedRetry';
}

// Upload file (cloud_storage.dart uploadFile): videos are stored with the
// images so posts can play them; every other file goes to cloud-files.
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ext = name => { const i = name.lastIndexOf('.'); return i < 0 || i === name.length - 1 ? '' : name.slice(i + 1).toLowerCase(); };
const VIDEO = new Set(['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', '3gp', 'wmv', 'flv', 'mpeg', 'mpg']);
const PLAYABLE = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', '3gp']);
export const isVideoName = name => VIDEO.has(ext(name || ''));
export const isPlayableVideoName = name => PLAYABLE.has(ext(name || ''));
export const isImageName = name => ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext(name || ''));
const MIME = {
  pdf: 'application/pdf', txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', xml: 'application/xml', html: 'text/html', htm: 'text/html', rtf: 'application/rtf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet', epub: 'application/epub+zip', zip: 'application/zip', mp3: 'audio/mpeg',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  '3gp': 'video/3gpp', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', mpeg: 'video/mpeg', mpg: 'video/mpeg',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
};
export const mimeTypeForName = name => MIME[ext(name || '')] || 'application/octet-stream';
// Upload file: documents only, so Android Chrome opens the file picker.
// With no accept list (or any image, video or audio type in it) Chrome asks
// for the camera and microphone and offers the camera first; pictures and
// videos have their own Upload media.
export const FILE_ACCEPT = 'application/*,text/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.rtf,.txt,.md,.log,.csv,.tsv,.json,.xml,.html,.htm,.epub,.zip';
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

export async function uploadFile(file, folderId) {
  const name = file.name || 'file', e = ext(name), video = VIDEO.has(e);
  const path = video ? `library_${uid()}_${Date.now()}_${randomId()}.${e}` : `${uid()}/${randomId()}${e ? `.${e}` : ''}`;
  const body = await put(video ? 'image-post' : 'cloud-files', path, file, mimeTypeForName(name), {
    'x-file-name': encodeURIComponent(name), ...(folderId ? { 'x-folder-id': folderId } : {}),
  });
  return body.file;
}

// Upload file in Cloud Service and the pickers: images keep the image
// flow (thumbnail), unplayable video formats are refused like in the app.
export const isImageFile = file => isImageName(file.name || '') || ((file.type || '').startsWith('image/') && !isVideoName(file.name || ''));
export async function uploadAny(file, folderId, { compress = false } = {}) {
  if (isImageFile(file)) {
    const body = compress ? await compressImage(file) : file;
    if (body.size > MAX_IMAGE_BYTES) throw new Error('too large');
    return uploadImage(body, folderId);
  }
  if (isVideoName(name) && !isPlayableVideoName(name)) throw new Error('video format');
  if (file.size > MAX_FILE_BYTES) throw new Error('too large');
  return uploadFile(file, folderId);
}

// Share links (CloudStorage.share + cloudShareMarkdown).
export async function share(fileIds = [], folderIds = []) {
  const { data, error } = await sb.rpc('create_cloud_share', { p_file_ids: fileIds, p_folder_ids: folderIds });
  if (error) throw error;
  return data;
}
// The folder's connection for other software (WebDAV); the key only comes
// with the answer that made it.
const connectionCall = async (name, args) => {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
};
export const getConnection = folderId => connectionCall('get_cloud_connection', { p_folder_id: folderId });
export const saveConnection = (folderId, canWrite, newKey = false) => connectionCall('save_cloud_connection', { p_folder_id: folderId, p_can_write: canWrite, p_new_key: newKey });
export const deleteConnection = folderId => connectionCall('delete_cloud_connection', { p_folder_id: folderId });
export const shareMarkdown = (tok, name, folder) => `[${folder ? '📁' : '🔗'} ${String(name || '').replace(/[[\]\n]/g, ' ').trim()}](https://shesayllc.com/file.html?s=${tok})`;

// MediaStorage.createSignedUrls: a time-limited link to a private file.
export async function signedUrl(bucket, path, expiresIn = 3600) {
  const res = await fetch(`${MEDIA}/api/sign`, {
    method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucket, paths: [path], expiresIn }),
  });
  const json = await res.json().catch(() => ({}));
  const url = (json.results || []).find(r => r.path === path)?.signedUrl;
  if (!res.ok || !url) throw new Error(json.error || 'sign failed');
  return url;
}

export async function moveItems(fileIds, folderIds, targetFolderId) {
  const { error } = await sb.rpc('move_cloud_items', { p_file_ids: fileIds, p_folder_ids: folderIds, p_target_folder_id: targetFolderId || null });
  if (error) throw error;
}
export async function renameItem(kind, id, name) {
  const { error } = await sb.rpc('rename_cloud_item', { p_kind: kind, p_id: String(id), p_name: name });
  if (error) throw error;
}
