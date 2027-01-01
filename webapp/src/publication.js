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

// purchased_contents.dart: what this reader has bought here (single items,
// folders, a monthly plan's unlocked items, or the whole publication).
export async function loadPurchased(id) {
  const uid = session()?.user?.id;
  if (!uid) return () => false;
  const [items, whole, monthly] = await Promise.all([
    sb.from('content_purchases').select('content_id').eq('purchaser_id', uid).eq('publication_id', id).is('revoked_at', null),
    sb.from('publication_subscriptions').select('publication_id').eq('subscriber_id', uid).eq('publication_id', id).is('refunded_at', null).limit(1),
    sb.rpc('get_my_monthly_unlocked_content_ids', { target_publication_id: id }),
  ]);
  const ids = new Set([
    ...(items.data || []).map(r => String(r.content_id)),
    ...(Array.isArray(monthly.data) ? monthly.data : []).filter(Boolean).map(v => String(typeof v === 'object' ? Object.values(v)[0] : v)),
  ]);
  const all = (whole.data || []).length > 0;
  return item => ids.has(String(item.id)) || (all && (item.is_paid === true || item.updates_paid === true));
}
