import { sb, session } from './sb.js';
import { t } from './i18n.js';

// Shared by the publication readers (publication_reader_folders.dart,
// publication_reader_actions.dart).
export const pubHref = (pub, extra = '') => `#/publication/${encodeURIComponent(pub.id)}${extra}${pub.publication_type ? `${extra.includes('?') ? '&' : '?'}type=${pub.publication_type}` : ''}`;
export const shareLink = id => `https://shesayllc.com/publication.html?id=${encodeURIComponent(id)}`;

// The publication's folders in the editor's order (position, then creation).
export function foldersFrom(rows) {
  const byId = new Map(), items = new Map();
  for (const row of rows || []) {
    const id = row.group_id && String(row.group_id);
    if (!id) continue;
    if (!items.has(id)) items.set(id, new Set());
    if (row.content_kind === 'folder') { if (!byId.has(id)) byId.set(id, row); continue; }
    if (!byId.has(id)) byId.set(id, row);
    if (row.content_id != null) items.get(id).add(String(row.content_id));
  }
  return [...byId.values()].sort((a, b) => {
    const pa = a.group_position, pb = b.group_position;
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    if (pa != null && pb == null) return -1;
    if (pa == null && pb != null) return 1;
    return String(a.group_created_at).localeCompare(String(b.group_created_at));
  }).map(row => ({
    id: String(row.group_id),
    name: String(row.group_name || '').trim() || t('fileGroupLabel'),
    price: row.group_price == null ? null : Number(row.group_price),
    parentId: row.group_parent_id ? String(row.group_parent_id) : null,
    itemIds: items.get(String(row.group_id)) || new Set(),
  }));
}

export async function loadFolders(id) {
  if (!session()) return [];
  const { data } = await sb.rpc('get_publication_subscription_group_items', { target_publication_id: id });
  return foldersFrom(data);
}

export async function canContribute(id) {
  const { data } = await sb.rpc('can_contribute_to_publication', { target_publication_id: id });
  return data === true;
}

export async function setBookmark(id, on) {
  const uid = session()?.user?.id;
  if (!uid) return false;
  const tracks = sb.from('tracks');
  const { error } = on
    ? await tracks.upsert({ user_id: uid, post_id: id }, { onConflict: 'user_id,post_id', ignoreDuplicates: true })
    : await tracks.delete().eq('user_id', uid).eq('post_id', id);
  return !error;
}
