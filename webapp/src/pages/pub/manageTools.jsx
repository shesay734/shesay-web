import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { toast } from '../../ui.js';
import { restrictionMessage } from '../../restrictions.js';
import { usePictures } from '../../uploadNotice.js';
import { Icon } from '../../icons.jsx';
import { Sheet } from '../../components/Sheet.jsx';
import { ask, choose, form, sheet } from '../../components/dialogs.jsx';

// publication_subscription_management_sheet.dart, everything but prices:
// New folder, the Manage → Confirm menu (Move, Rename, Pin, List, Delist,
// Remove from publication, Delete folder) and Add volume. Price entries
// stay greyed on the web.
// l10n: moveAction renameAction pinAction unpinAction bringOnlineAction takeOfflineAction removeFromPublicationAction deleteGroupAction editSubscriptionAction makeFreeAction addToMonthlyPlan removeFromMonthlyPlanAction
// l10n: movedIntoGroup movedOutOfGroup nameUpdated groupCreated folderDeleted deleteFolderNotEmpty setFailedRetry operationFailedRetry manageOwnContentOnly
// l10n: publishSubmittedForReview contentBroughtOnline nothingBroughtOnline contentTakenOfflineDone contentRemovedAndDelisted takeOfflineFolderConfirm yesAction noAction
// l10n: fileGroupLabel moveToPublicationRoot sortOrderNote allowAutoSort moveIntoGroupAction add enterName newGroupAction addVolume addVolumePrefix addVolumeSuffix

const restriction = error => String(error?.message || '').trim();

// _run: the change, then a refresh, then the message.
async function run(op, onChanged, success) {
  try { await op(); } catch (error) { toast(restriction(error) || t('setFailedRetry')); return false; }
  try { await onChanged(); } catch (_) { /* the change itself went through */ }
  if (success) toast(success);
  return true;
}
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };

// selectableGalleryMediaUrls: one's own pictures that are not in it yet.
export async function galleryChoices(publicationId) {
  const { data } = await sb.from('user_media').select('public_url,publication_id').eq('owner_id', session()?.user?.id).eq('kind', 'image');
  return new Set((data || []).filter(m => m.publication_id !== publicationId).map(m => m.public_url));
}

// addImagesToGallery: pictures of one's own Cloud Service join the gallery (and
// the open folder), once they are stored. Answers whether they did.
export const addToGallery = (publicationId, urls, { folderId = null, done = null } = {}) => usePictures(urls, {
  spot: `gallery ${crypto.randomUUID()}`, done, failed: error => restrictionMessage(error) || t(error.message === 'none' ? 'selectedImagesUnavailable' : 'opFailed'),
  save: async () => {
    const { data, error } = await sb.from('user_media').update({ publication_id: publicationId }).eq('owner_id', session()?.user?.id).in('public_url', [...new Set(urls)]).select('id,public_url');
    if (error) throw error;
    if (!data?.length) throw new Error('none');
    if (!folderId) return;
    const ids = urls.map(url => data.find(m => m.public_url === url)?.id).filter(Boolean);
    await rpc('assign_publication_contents_to_subscription_group', { target_publication_id: publicationId, target_group_id: folderId, target_content_kind: 'media', target_content_ids: ids, allow_auto_sort: true });
  },
});

// New folder (free; a price comes later with Set price).
// A forum post dragged onto a folder (null: out of every folder).
export const moveForumPost = (postId, folderId, onChanged) => run(() => rpc('place_forum_post', { target_post_id: postId, target_folder_id: folderId }), onChanged, folderId ? t('movedIntoGroup') : t('movedOutOfGroup'));
export async function newFolder(publicationId, parentId, onChanged) {
  let defaults = null;
  try { const rows = await rpc('get_publication_subscription_group_defaults', { target_publication_id: publicationId }); defaults = Array.isArray(rows) ? rows[0] : null; } catch (_) {}
  if (!defaults) { toast(t('setFailedRetry')); return; }
  const values = await form({ title: t('newGroupAction'), fields: [{ label: t('fileGroupLabel'), hint: t('enterName') }] });
  if (!values) return;
  await run(() => rpc('create_publication_subscription_group', {
    target_publication_id: publicationId, requested_name: values[0], requested_color: String(defaults.color || ''),
    requested_group_code: String(defaults.group_code || ''), ...(parentId ? { requested_parent_id: parentId } : {}),
  }), onChanged, t('groupCreated'));
}

// Add volume: a new volume starts at chapter n (set_publication_chapter_volumes
// also renumbers other authors' chapters this editor cannot read).
export async function addVolume(publicationId, chapters, onChanged) {
  const values = await form({ title: t('addVolume'), fields: [{ label: t('addVolumePrefix'), suffix: t('addVolumeSuffix'), numeric: true }] });
  const n = parseInt(values?.[0], 10);
  if (!values || !n) return;
  const target = chapters.find(c => Number(c.chapter_num) === n);
  if (!target) return;
  const v = Number(target.volume_num) || 1;
  const volumes = [];
  for (const c of chapters) {
    const cv = Number(c.volume_num) || 1, cn = Number(c.chapter_num) || 0;
    const next = cv === v && cn >= n ? v + 1 : cv > v ? cv + 1 : cv;
    if (next !== cv) volumes.push({ id: c.id, volume_num: next });
  }
  if (volumes.length) await run(() => rpc('set_publication_chapter_volumes', { target_publication_id: publicationId, target_volumes: volumes }), onChanged);
}

// Move: the root, then the folder tree; a folder never goes into itself or
// one of its own folders; locked (someone else's paid) folders are greyed.
async function pickFolder(publicationId, movingFolderIds, selectedIds) {
  let groups = [];
  try { groups = (await rpc('get_manageable_publication_subscription_groups', { target_publication_id: publicationId })) || []; } catch (_) {}
  const listed = new Set(groups.map(g => String(g.id)));
  const children = new Map();
  for (const g of groups) { const p = listed.has(String(g.parent_id)) ? String(g.parent_id) : null; if (!children.has(p)) children.set(p, []); children.get(p).push(g); }
  const movingParents = new Set(groups.filter(g => movingFolderIds.has(String(g.id))).map(g => String(g.parent_id)));
  const leavesPaid = groups.some(g => g.locked === true && (movingParents.has(String(g.id)) || (g.item_ids || []).some(id => selectedIds.has(String(id)))));
  const rows = [];
  const addLevel = (parent, depth, blocked) => {
    for (const g of children.get(parent) || []) {
      const id = String(g.id), inMoving = blocked || movingFolderIds.has(id);
      rows.push({ g, depth, greyed: inMoving || leavesPaid || g.locked === true });
      if (depth < 63) addLevel(id, depth + 1, inMoving);
    }
  };
  addLevel(null, 0, false);
  return sheet(done => (
    <Sheet title={t('fileGroupLabel')} onClose={() => done(null)}>
      <div class="move-list">
        <button class="move-row" disabled={leavesPaid} onClick={() => done('root')}><Icon name="folder" size={22} color="#000" /><span>{t('moveToPublicationRoot')}</span></button>
        {rows.map(({ g, depth, greyed }) => (
          <button key={g.id} class="move-row folder" disabled={greyed} style={{ paddingLeft: `${13 + 16 * depth}px` }} onClick={() => done(g)}>
            <Icon name="folder" size={22} color={greyed ? '#c4c4c4' : '#000'} /><span>{String(g.name || '').trim() || t('fileGroupLabel')}</span><Icon name="chevronRight" size={18} color="rgba(0,0,0,.4)" />
          </button>
        ))}
      </div>
    </Sheet>
  ));
}

const continuous = (ordered, ids) => {
  const idx = ordered.map((it, i) => (ids.has(String(it.id)) ? i : -1)).filter(i => i >= 0);
  return idx.length === ids.size && idx.length > 0 && idx[idx.length - 1] - idx[0] + 1 === idx.length;
};

async function move(publicationId, contents, folders, ordered, forum, onChanged) {
  const movingFolderIds = new Set(folders.map(f => f.id));
  const choice = await pickFolder(publicationId, movingFolderIds, new Set(contents.map(c => String(c.id))));
  if (!choice) return;
  const targetId = choice === 'root' ? null : String(choice.id);
  const moveFolders = async () => { for (const f of folders) await rpc('move_publication_folder', { target_group_id: f.id, target_parent_id: targetId }); };
  if (!targetId) {
    await run(async () => {
      await moveFolders();
      for (const c of contents) {
        if (forum && c._kind === 'post') await rpc('place_forum_post', { target_post_id: c.id, target_folder_id: null });
        else await rpc('remove_publication_content_from_folder', { target_publication_id: publicationId, target_content_kind: c._kind, target_content_id: c.id });
      }
    }, onChanged, t('movedOutOfGroup'));
    return;
  }
  let autoSort = false;
  if (contents.length) {
    const ids = new Set([...(choice.item_ids || []).map(String).filter(Boolean), ...contents.map(c => String(c.id))]);
    if (contents[0]._kind !== 'post' && !continuous(ordered, ids)) {
      if (!(await ask({ title: t('fileGroupLabel'), message: t('sortOrderNote'), confirmLabel: t('allowAutoSort') }))) return;
      autoSort = true;
    } else {
      const label = contents[0]._kind === 'media' ? t('folderItemsImages', { count: contents.length }) : contents[0]._kind === 'chapter' ? t('folderItemsChapters', { count: contents.length }) : t('folderItemsPosts', { count: contents.length });
      if (!(await ask({ title: t('moveIntoGroupAction'), message: t('addItemsToFolderConfirm', { items: label, group: String(choice.name || '') }), confirmLabel: t('add') }))) return;
    }
  }
  await run(async () => {
    await moveFolders();
    if (!contents.length) return;
    const kind = contents[0]._kind, ids = contents.map(c => c.id);
    if (forum && kind === 'post') { for (const id of ids) await rpc('place_forum_post', { target_post_id: id, target_folder_id: targetId }); }
    else if (kind === 'post') await rpc('assign_publication_posts_to_subscription_group', { target_publication_id: publicationId, target_group_id: targetId, target_content_ids: ids });
    else await rpc('assign_publication_contents_to_subscription_group', { target_publication_id: publicationId, target_group_id: targetId, target_content_kind: kind, target_content_ids: ids, allow_auto_sort: autoSort });
  }, onChanged, t('movedIntoGroup'));
}

async function listContents(publicationId, selected, onChanged) {
  let result = {};
  try { result = (await rpc('list_publication_contents', { target_publication_id: publicationId, target_content_ids: selected.map(s => s.id) })) || {}; }
  catch (error) { toast(restriction(error) || t('operationFailedRetry')); return; }
  const review = result.review || [];
  for (const r of review) {
    const body = r.kind === 'chapter' ? { kind: 'text', chapter_id: r.id } : { kind: 'text', value: `${r.title || ''}\n${r.content || ''}`, post_id: r.id, context: 'source_settings' };
    try { await sb.functions.invoke('moderate-content', { body }); } catch (_) {}
  }
  const changed = Number(result.changed || 0);
  toast(t(review.length ? 'publishSubmittedForReview' : changed > 0 || selected.some(s => s._kind === 'group') ? 'contentBroughtOnline' : 'nothingBroughtOnline'));
  await onChanged();
}

async function deleteFolder(folder, onChanged) {
  const { data } = await sb.from('content_subscription_group_items').select('content_id').eq('group_id', folder.id).limit(1);
  if (data?.length) { toast(t('deleteFolderNotEmpty')); return; }
  if (!(await ask({ title: t('deleteGroupAction'), message: t('deleteFolderConfirm', { name: folder.name }) }))) return;
  const { error } = await sb.rpc('delete_empty_publication_subscription_group', { target_group_id: folder.id });
  if (error) { toast(error.code === '23514' ? t('deleteFolderNotEmpty') : restriction(error) || t('operationFailedRetry')); return; }
  toast(t('folderDeleted'));
  await onChanged();
}

// Manage → Confirm. `selected` holds contents ({ id, _kind, _author }) and
// folders ({ id, _kind: 'group', name, ownerId }).
export async function showActions({ publicationId, selected, canManage, ordered, onChanged, pin, pinnedIds = new Set(), listing = true, forum = false }) {
  const me = session()?.user?.id;
  const folders = selected.filter(s => s._kind === 'group');
  const contents = selected.filter(s => s._kind !== 'group');
  const othersWork = selected.some(s => (s._kind === 'group' ? s.ownerId != null && s.ownerId !== me : s._author != null && s._author !== me));
  if (othersWork && !canManage) { toast(t('manageOwnContentOnly')); return; }
  const authorOnly = !othersWork;
  const folderLocked = folders.some(f => f.ownerId == null) && !canManage;
  const allPinned = contents.length > 0 && contents.every(c => pinnedIds.has(String(c.id)));
  const action = await choose([
    selected.length && { label: t('moveAction'), value: 'move', disabled: folderLocked },
    folders.length && { label: t('renameAction'), value: 'rename', disabled: !!contents.length || !authorOnly || folderLocked },
    pin && contents.length && { label: t(allPinned ? 'unpinAction' : 'pinAction'), value: 'pin' },
    listing && selected.length && { label: t('bringOnlineAction'), value: 'list', disabled: folderLocked },
    listing && selected.length && { label: t('takeOfflineAction'), value: 'delist', disabled: folderLocked },
    selected.length && { label: t('removeFromPublicationAction'), value: 'remove', disabled: folderLocked },
    folders.length && { label: t('deleteGroupAction'), value: 'delete', disabled: !authorOnly || folderLocked },
    { label: t('editSubscriptionAction'), disabled: true },
    { label: t('makeFreeAction'), disabled: true },
    { label: t('addToMonthlyPlan'), disabled: true },
    { label: t('removeFromMonthlyPlanAction'), disabled: true },
  ]);
  if (!action) return;
  const ids = selected.map(s => s.id);
  if (action === 'move') await move(publicationId, contents, folders, ordered, forum, onChanged);
  else if (action === 'rename') {
    const names = await form({ title: t('renameAction'), fields: folders.map(f => ({ label: t('fileGroupLabel'), value: f.name, max: 40 })) });
    if (!names) return;
    await run(async () => { for (let i = 0; i < folders.length; i++) if (names[i] && names[i] !== folders[i].name) await rpc('rename_publication_folder', { target_group_id: folders[i].id, new_name: names[i] }); }, onChanged, t('nameUpdated'));
  } else if (action === 'pin') await pin(contents, !allPinned);
  else if (action === 'list') await listContents(publicationId, selected, onChanged);
  else if (action === 'delist') {
    if (folders.length && !(await ask({ title: t('takeOfflineAction'), message: t('takeOfflineFolderConfirm'), confirmLabel: t('yesAction') }))) return;
    await run(() => rpc('delist_publication_contents', { target_publication_id: publicationId, target_content_ids: ids }), onChanged, t('contentTakenOfflineDone'));
  } else if (action === 'remove') await run(() => rpc('move_publication_contents', { target_publication_id: publicationId, target_content_ids: ids }), onChanged, t('contentRemovedAndDelisted'));
  else if (action === 'delete') { for (const f of folders) await deleteFolder(f, onChanged); }
}
