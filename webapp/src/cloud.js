import { sb, uid } from './sb.js';

// cloud_storage.dart, the parts the web uses. Images go to the media Worker
// as they are (the server never alters them); the browser makes the
// thumbnail, like the app.
const MEDIA = 'https://media.shesayllc.com';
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

export async function loadCloud() {
  const { data, error } = await sb.rpc('get_cloud_storage');
  if (error) throw error;
  return data;
}

async function token() {
  const { data } = await sb.auth.getSession();
  return data.session?.access_token;
}

async function put(bucket, path, body, type, headers = {}, upsert = false) {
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

export function cloudError(error) {
  const m = String(error?.message || '');
  if (m.includes('Not enough cloud storage')) return 'cloudStorageFull';
  if (m.includes('too large')) return 'cloudFileTooLarge';
  return 'operationFailedRetry';
}
