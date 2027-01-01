import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { currentUrl } from '../../media.js';
import { previewText } from '../../format.js';
import { toast } from '../../ui.js';
import { restrictionMessage } from '../../restrictions.js';
import { usePictures } from '../../uploadNotice.js';
import { Icon } from '../../icons.jsx';
import { CloudPicker } from '../../components/CloudPicker.jsx';
import { OpenFolderHeader } from './Folders.jsx';
import { ColorDot, ColorSheet } from '../../components/ColorSheet.jsx';
import { CompactPost } from '../../components/CompactPost.jsx';
import { FabBar } from '../../components/FabBar.jsx';
import { moveForumPost, newFolder, addVolume, addToGallery, galleryChoices, showActions } from './manageTools.jsx';

// The publication's editor (publication_editor_page / publication_manage_page
// / forum_editor_page / publication_gallery_manage_page) from
// get_publication_editor_bundle, with the app's FAB menu as the bottom bar:
// Manage (→ Select all / Confirm / Cancel), Show Author, Publication
// settings; then Managers / Invitations (novels), the type's New action,
// Add volume (novels), New folder and Review. Confirm opens the app's
// management menu; only its price entries are greyed on the web. Folders
// and gallery images reorder by dragging (the app's long-press drag); a
// gallery sets its page turning, a forum its background and each tab's
// posting permission.
// l10n: newChapter publishReport newPostAction uploadImage showAuthorAction publicationSettings managerList inviteList addVolume newGroupAction review selectAllAction confirm cancel manage
const two = n => String(n).padStart(2, '0');
const when = raw => { const d = new Date(raw); return isNaN(d) ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

export default function PubManage({ id }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [openFolder, setOpenFolder] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [showAuthors, setShowAuthors] = useState(false);
  // ?add=1 (the gallery reader's Create) opens the image picker at once.
  const [picking, setPicking] = useState(() => new URLSearchParams(location.hash.split('?')[1] || '').get('add') === '1');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(null); // { kind: 'group' | 'media', id }
  const [pickingBg, setPickingBg] = useState(false);
  const [coloring, setColoring] = useState(false);
  const newId = useRef(crypto.randomUUID());
  const uid = session()?.user?.id;

  const load = async () => {
    const { data: d, error } = await sb.rpc('get_publication_editor_bundle', { target_publication_id: id });
    if (error || !d?.publication) { setFailed(true); return; }
    setFailed(false);
    setData(d);
  };
  useEffect(() => { load(); }, [id]);
  if (failed) return <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;

  const pub = data.publication;
  const type = pub.publication_type;
  const owner = data.is_owner === true;
  const canManage = data.can_manage === true || owner;
  const folders = (data.groups || []).filter(g => !g.archived_at).map(g => ({
    id: String(g.id), name: String(g.name || '').trim() || t('fileGroupLabel'), price: g.price == null ? null : Number(g.price),
    parentId: g.parent_id ? String(g.parent_id) : null, itemIds: new Set((g.item_ids || []).map(String)), ownerId: g.owner_id ?? null,
  }));
  const items = type === 'novel'
    ? [...(data.chapters || [])].sort((a, b) => (a.chapter_num || 0) - (b.chapter_num || 0)).map(c => ({ ...c, _kind: 'chapter', _author: c.author_id }))
    : type === 'gallery'
      ? [...(data.images || [])].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)).map(m => ({ ...m, _kind: 'media', _author: m.owner_id }))
      : [...(data.reports || [])].map(p => ({ ...p, _kind: 'post', _author: p.author_id }));
  const mine = it => it._author === uid;
  const actable = it => canManage || mine(it);
  const foldered = new Set(folders.flatMap(f => [...f.itemIds]));
  const level = folders.filter(f => f.parentId === (openFolder?.id ?? null));
  const shown = openFolder ? items.filter(it => openFolder.itemIds.has(String(it.id))) : items.filter(it => !foldered.has(String(it.id)));
  const selectedItems = items.filter(it => picked.has(String(it.id)));
  const selectedFolders = folders.filter(f => picked.has(f.id)).map(f => ({ ...f, _kind: 'group' }));
  const delisted = it => it.is_delisted === true || (it.status && it.status !== 'listed');
  const toggle = key => setPicked(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });

  const open = it => {
    if (selecting) { toggle(String(it.id)); return; }
    if (it._kind === 'chapter') location.hash = mine(it) ? `/publication/${id}/chapter/${it.id}/edit` : `/publication/${id}/chapter/${it.id}?type=novel`;
    else if (it._kind === 'post') location.hash = mine(it) && delisted(it) ? `/write/${type === 'forum' ? 'daily' : 'report'}?id=${it.id}` : `/post/${it.id}`;
  };
  const create = async () => {
    if (busy) return;
    if (type === 'gallery') { setPicking(await galleryChoices(id)); return; }
    if (type !== 'novel') {
      // Forums: into the open tab (a root folder), or the folder open in it.
      let root = openFolder;
      while (root?.parentId) root = folders.find(f => f.id === root.parentId);
      const place = type === 'forum' && root ? `&tab=${root.id}${root === openFolder ? '' : `&folder=${openFolder.id}`}` : '';
      location.hash = `/write/${type === 'forum' ? 'daily' : 'report'}?publication=${encodeURIComponent(id)}${place}`;
      return;
    }
    setBusy(true);
    const chapterId = newId.current;
    const { error } = await sb.rpc('create_novel_editor_chapter', { target_publication_id: id, new_chapter_id: chapterId, target_group_id: openFolder?.id ?? null, chapter_title: '' });
    setBusy(false);
    if (error) { toast(error.message || t('opFailed')); return; }
    newId.current = crypto.randomUUID();
    location.hash = `/publication/${id}/chapter/${chapterId}/edit`;
  };
  const addImages = picks => {
    setPicking(false);
    addToGallery(id, picks.map(p => p.url), { folderId: openFolder?.id, done: !canManage && pub.submission_mode === 'all_review' ? t('submittedReview') : null }).then(saved => saved && load());
  };
  const reload = async () => { setPicked(new Set()); setSelecting(false); await load(); };
  const authorName = uidOf => (data.authors || []).find(a => String(a.id) === String(uidOf))?.nickname || '';
  const ownerTag = uidOf => (showAuthors && uidOf ? <span class="owner-tag">{authorName(uidOf) || t('user')}</span> : null);
  const pinnedIds = new Set(items.filter(it => it.is_pinned === true).map(it => String(it.id)));
  const confirm = () => {
    const chosen = [...selectedFolders, ...selectedItems];
    if (!chosen.length) { toast(t('selectDraftFirst')); return; }
    setSelecting(false);
    showActions({
      publicationId: id, selected: chosen, canManage, ordered: items, onChanged: reload, forum: type === 'forum', listing: type !== 'gallery', pinnedIds,
      pin: type === 'report_collection' ? async (list, should) => {
        const { error } = await sb.rpc('set_report_collection_pinned_posts', { target_publication_id: id, target_post_ids: list.map(c => c.id), should_pin: should });
        if (error) toast(error.message || t('operationFailedRetry')); else reload();
      } : null,
    }).finally(() => setPicked(new Set()));
  };
  const folderAllowed = canManage || owner || pub.allow_member_folders === true;

  // Folder order (ReorderableListView in every editor): drag a folder onto
  // another in the same level; the other folders keep their places.
  const allGroups = (data.groups || []).filter(g => !g.archived_at);
  const dropGroup = async targetId => {
    const from = dragging?.kind === 'group' ? dragging.id : null;
    setDragging(null);
    if (!from || from === targetId) return;
    const parent = openFolder?.id ?? null;
    const siblings = allGroups.filter(g => (g.parent_id ? String(g.parent_id) : null) === parent);
    const oldIndex = siblings.findIndex(g => String(g.id) === from);
    const newIndex = siblings.findIndex(g => String(g.id) === targetId);
    if (oldIndex < 0 || newIndex < 0) return;
    siblings.splice(newIndex, 0, siblings.splice(oldIndex, 1)[0]);
    let k = 0;
    const next = allGroups.map(g => ((g.parent_id ? String(g.parent_id) : null) === parent ? siblings[k++] : g));
    const before = data;
    setData({ ...data, groups: [...next, ...(data.groups || []).filter(g => g.archived_at)] });
    const { error } = await sb.rpc('reorder_publication_subscription_groups', { target_publication_id: id, ordered_group_ids: next.map(g => g.id) });
    if (error) { setData(before); toast(error.message || t('opFailed')); return; }
    load();
  };
  // Gallery: drag an image onto another to move it there (move_publication_media,
  // whose position counts the whole gallery, not the open folder).
  const dropMedia = async targetId => {
    const from = dragging?.kind === 'media' ? dragging.id : null;
    setDragging(null);
    if (!from || from === targetId) return;
    const position = items.findIndex(it => String(it.id) === targetId);
    if (position < 0) return;
    const { error } = await sb.rpc('move_publication_media', { target_media_id: from, requested_position: position });
    if (error) { toast(error.message || t('imageReorderFailed')); return; }
    load();
  };
  // Gallery page turning (update_gallery_page_direction).
  const direction = pub.gallery_page_direction === 'vertical' ? 'vertical' : 'horizontal';
  const setDirection = async value => {
    if (value === direction) return;
    const before = data;
    setData({ ...data, publication: { ...pub, gallery_page_direction: value } });
    const { error } = await sb.rpc('update_gallery_page_direction', { target_publication_id: id, target_direction: value });
    if (error) { setData(before); toast(error.message || t('opFailed')); }
  };
  // Forums (forum_editor_page.dart): each tab (a root folder) says who may post
  // in it, set by the owner; managers set the forum background; at most 5 tabs.
  const tabs = type === 'forum' ? (data.tabs || []) : [];
  const tabOf = folderId => tabs.find(tb => String(tb.id) === folderId);
  const setTabPermission = async (tab, value) => {
    const before = data;
    setData({ ...data, tabs: tabs.map(tb => (tb === tab ? { ...tb, posting_permission: value } : tb)) });
    const { error } = await sb.from('forum_tabs').update({ posting_permission: value }).eq('id', tab.id);
    if (error) { setData(before); toast(error.message || t('opFailed')); }
  };
  const setBackground = async ([{ url }]) => {
    setPickingBg(false);
    const saved = await usePictures([url], {
      spot: `background ${id}`, done: t('opSuccess'), failed: error => restrictionMessage(error) || t('opFailed'),
      save: async () => { const { error } = await sb.from('posts').update({ background_image_url: url }).eq('id', id); if (error) throw error; },
    });
    if (saved) load();
  };
  const setPageColor = async value => {
    if (value === (pub.page_color || null)) return;
    const { error } = await sb.from('posts').update({ page_color: value }).eq('id', id);
    if (error) { toast(restrictionMessage(error) || t('opFailed')); return; }
    toast(t('opSuccess'));
    load();
  };
  // A forum post dropped on a folder goes into it; on the open folder's
  // header, one folder up.
  const dropPost = async folderId => {
    const from = dragging?.kind === 'post' ? dragging.id : null;
    setDragging(null);
    if (from) await moveForumPost(from, folderId, load);
  };
  const addFolder = () => {
    if (type === 'forum' && !openFolder && tabs.length >= 5) { toast(t('maxFiveSections')); return; }
    newFolder(id, openFolder?.id ?? null, load);
  };
  const review = canManage && pub.submission_mode === 'all_review';
  const newAction = type === 'novel' ? 'newChapter' : type === 'report_collection' ? 'publishReport' : type === 'forum' ? 'newPostAction' : 'uploadImage';
  const upper = [
    ...(selecting
      ? [{ label: t('selectAllAction'), ext: true, onClick: () => setPicked(new Set([...level.map(f => f.id), ...shown.map(it => String(it.id))])) },
         { label: t('confirm'), ext: true, onClick: confirm },
         { label: t('cancel'), ext: true, onClick: () => { setSelecting(false); setPicked(new Set()); } }]
      : [{ label: t('manage'), onClick: () => setSelecting(true) }]),
    { label: t('showAuthorAction'), onClick: () => setShowAuthors(v => !v) },
    owner && { label: t('publicationSettings'), href: `#/publication/${encodeURIComponent(id)}/settings` },
  ];
  const primary = [
    type === 'novel' && owner && pub.management_mode === 'invite_only' && { label: t('managerList'), href: `#/publication/${encodeURIComponent(id)}/members?admins=1` },
    type === 'novel' && owner && pub.submission_mode === 'invite_only' && { label: t('inviteList'), href: `#/publication/${encodeURIComponent(id)}/members` },
    { label: t(newAction), disabled: busy, onClick: create },
    type === 'novel' && canManage && { label: t('addVolume'), onClick: () => addVolume(id, data.chapters || [], load) },
    folderAllowed && { label: t('newGroupAction'), onClick: addFolder },
    review && { label: t('review'), href: `#/publication/${encodeURIComponent(id)}/review?type=${type}` },
  ];
  const title = it => (it._kind === 'chapter' ? it.title || t('chapterTitle', { n: it.chapter_num }) : String(it.title || '').trim() || previewText(it.content || '').replace(/\s+/g, ' ').trim() || t('noTitle'));

  const pick = key => (selecting ? <span class={`pick round${picked.has(key) ? ' on' : ''}`} /> : null);
  const row = it => (
    <div key={it.id} class={`manage-row${delisted(it) ? ' off' : ''}`} onClick={() => open(it)}>
      <span class="manage-main">
        <span class="manage-title">{it.is_pinned && <Icon name="arrowUp" size={14} color="#bb69fb" />}{title(it)}</span>
        <span class="manage-sub">{when(it.created_at)}{it.is_paid ? ' · ' : ''}{it.is_paid && <Icon name="lock" size={12} color="#9e9e9e" />}</span>
      </span>
      {ownerTag(it._author)}
      {pick(String(it.id))}
    </div>
  );
  const postRow = it => (
    <CompactPost key={it.id} post={type === 'forum' ? { ...it, post_type: 'daily' } : { ...it, title: it.title || t('noTitle') }} author={(data.authors || []).find(a => String(a.id) === String(it._author))}
      picked={selecting ? picked.has(String(it.id)) : null} onClick={() => open(it)}
      draggable={type === 'forum' && !selecting && canManage} onDragStart={() => setDragging({ kind: 'post', id: String(it.id) })} onDragEnd={() => setDragging(null)} />
  );
  // Novels: chapters under their volume (a selected volume selects its chapters).
  const listRows = [];
  let lastVolume = null;
  for (const it of shown) {
    if (type === 'novel' && !openFolder) {
      const volume = Math.max(1, parseInt(it.volume_num, 10) || 1);
      if (volume !== lastVolume) {
        const inVolume = shown.filter(c => Math.max(1, parseInt(c.volume_num, 10) || 1) === volume).map(c => String(c.id));
        const all = inVolume.every(k => picked.has(k));
        listRows.push(
          <div key={`v${volume}`} class="toc-volume manage-volume" onClick={() => selecting && setPicked(sel => { const n = new Set(sel); inVolume.forEach(k => (all ? n.delete(k) : n.add(k))); return n; })}>
            <span>{t('novelVolumeLabel', { number: String(volume) })}</span>
            {selecting && <span class={`pick round${all ? ' on' : ''}`} />}
          </div>,
        );
        lastVolume = volume;
      }
    }
    listRows.push(it._kind === 'post' ? postRow(it) : row(it));
  }

  return (
    <div class="pub-page pub-manage">
      <div class="page-title-row">
        <h1 class="page-title">{t('publicationEdit')}</h1>
        {type === 'gallery' && (
          <label class="title-select">{t('pageTurnMode')}
            <select value={direction} disabled={!canManage} onChange={e => setDirection(e.currentTarget.value)}>
              <option value="vertical">{t('scrollVertical')}</option>
              <option value="horizontal">{t('scrollHorizontal')}</option>
            </select>
          </label>
        )}
      </div>
      {type === 'forum' && canManage && !openFolder && (
        <button class="settings-row forum-bg-row" onClick={() => setPickingBg(true)}>
          <span>{t('forumBackground')}</span>
          <span class="forum-bg-end">{pub.background_image_url && <img src={currentUrl(pub.background_image_url)} alt="" />}<Icon name="chevronRight" size={20} color="#9e9e9e" /></span>
        </button>
      )}
      {type === 'forum' && owner && !openFolder && (
        <button class="settings-row forum-bg-row" onClick={() => setColoring(true)}>
          <span>{t('forumPageColor')}</span>
          <span class="forum-bg-end"><ColorDot value={pub.page_color} /><Icon name="chevronRight" size={20} color="#9e9e9e" /></span>
        </button>
      )}
      {openFolder && <div onDragOver={e => dragging?.kind === 'post' && e.preventDefault()} onDrop={e => { e.preventDefault(); dropPost(openFolder.parentId); }}><OpenFolderHeader folder={openFolder} onBack={() => setOpenFolder(openFolder.parentId ? folders.find(f => f.id === openFolder.parentId) || null : null)} reportReader={type === 'report_collection'} /></div>}
      {level.map(f => {
        const tab = !openFolder ? tabOf(f.id) : null;
        return (
          <div key={f.id} class={`folder-bar${type === 'report_collection' ? ' white' : ''}${dragging?.id === f.id ? ' dragging' : ''}`}
            draggable={!selecting && (canManage || owner)} onDragStart={() => setDragging({ kind: 'group', id: f.id })} onDragEnd={() => setDragging(null)}
            onDragOver={e => ['group', 'post'].includes(dragging?.kind) && e.preventDefault()} onDrop={e => { e.preventDefault(); if (dragging?.kind === 'post') dropPost(f.id); else dropGroup(f.id); }}
            onClick={() => (selecting ? toggle(f.id) : setOpenFolder(f))}>
            <span class="folder-name">{f.name}</span>
            {ownerTag(f.ownerId)}
            {tab && !selecting && (
              <select class="tab-permission" value={tab.posting_permission === 'admin_only' ? 'admin_only' : 'all_contributors'} disabled={!owner}
                onClick={e => e.stopPropagation()} onChange={e => setTabPermission(tab, e.currentTarget.value)}>
                <option value="admin_only">{t('adminsOnly')}</option>
                <option value="all_contributors">{t('allCoCreators')}</option>
              </select>
            )}
            {selecting ? pick(f.id) : <Icon name="arrowForward" size={24} color="#000" />}
          </div>
        );
      })}
      {type === 'gallery' ? (
        <div class="manage-grid">
          {shown.map(it => {
            const locked = it.is_paid === true || it.bucket_id === 'paid-publication-media' || !it.public_url;
            return (
              <button key={it.id} class={`manage-tile${delisted(it) ? ' off' : ''}${picked.has(String(it.id)) ? ' picked' : ''}${dragging?.id === String(it.id) ? ' dragging' : ''}`} onClick={() => open(it)}
                draggable={!selecting && canManage} onDragStart={() => setDragging({ kind: 'media', id: String(it.id) })} onDragEnd={() => setDragging(null)}
                onDragOver={e => dragging?.kind === 'media' && e.preventDefault()} onDrop={e => { e.preventDefault(); dropMedia(String(it.id)); }}>
                {locked ? <span class="manage-locked"><Icon name="lock" size={20} color="#9e9e9e" /></span> : <img src={currentUrl(it.public_url)} alt="" loading="lazy" />}
                {showAuthors && it._author && <span class="owner-tag tile">{authorName(it._author) || t('user')}</span>}
                {pick(String(it.id))}
              </button>
            );
          })}
        </div>
      ) : listRows}
      {!shown.length && !level.length && <p class="empty-inline pub-empty">{t(type === 'novel' ? 'novelNoChapters' : 'noContent')}</p>}
      <FabBar upper={upper} primary={primary} />
      {picking && <CloudPicker only="images" allowed={picking} onClose={() => setPicking(false)} onPick={addImages} />}
      {coloring && <ColorSheet title={t('forumPageColor')} current={pub.page_color} onClose={() => setColoring(false)} onSave={setPageColor} />}
      {pickingBg && <CloudPicker only="images" max={1} onClose={() => setPickingBg(false)} onPick={setBackground} />}
    </div>
  );
}
