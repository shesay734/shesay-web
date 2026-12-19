import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';
import { Avatar } from '../components/Avatar.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { useMe } from '../components/Sidebars.jsx';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { FabBar } from '../components/FabBar.jsx';
import { ToggleTile } from '../components/Toggle.jsx';
import { ask, choose, form, sheet } from '../components/dialogs.jsx';
import { matchesContentSearch } from '../search.js';
import { loadCloud, uploadAny, createFolder, deleteItems, cloudError, isImage, fileName, formatBytes, thumbOf, PAID_BUCKET, MEDIA, token, share, signedUrl, moveItems, renameItem, FILE_ACCEPT } from '../cloud.js';

// l10n: deleteImageFailed movedIntoGroup nameUpdated deleted
// l10n: cloudFolderShared drafts cloudFolderImages cloudFolderVideos cloudFolderDocuments cloudFolderOther report daily novel publication
const SYSTEM = { shared: 'cloudFolderShared', drafts: 'drafts', images: 'cloudFolderImages', videos: 'cloudFolderVideos', documents: 'cloudFolderDocuments', other: 'cloudFolderOther', 'drafts:report': 'report', 'drafts:daily': 'daily', 'drafts:novel': 'novel', 'drafts:publication': 'publication' };
export const folderName = f => (SYSTEM[f.system_key] ? t(SYSTEM[f.system_key]) : f.name || '');

// cloud_folder_picker.dart: the folder tree; Drafts and [blocked] folders
// (a moving folder and everything inside it) greyed. Tap, then Confirm.
function FolderPicker({ folders, blocked, done }) {
  const [choice, setChoice] = useState(undefined);
  const rows = [];
  const level = (parent, depth) => {
    for (const f of folders.filter(x => (x.parent_id || null) === parent)) {
      rows.push({ f, depth, enabled: f.system_key !== 'drafts' && !blocked.has(f.id) });
      if (depth < 63) level(f.id, depth + 1);
    }
  };
  level(null, 0);
  const row = (id, name, depth, enabled) => (
    <button key={id || 'root'} class={`move-row folder${choice === id ? ' chosen' : ''}`} disabled={!enabled} style={{ paddingLeft: `${13 + 16 * depth}px` }} onClick={() => setChoice(id)}>
      <Icon name="folder" size={22} color={enabled ? '#000' : '#c4c4c4'} /><span>{name}</span>{choice === id && <Icon name="check" size={22} color="#bb69fb" />}
    </button>
  );
  return (
    <Sheet title={t('moveAction')} onClose={() => done(undefined)} onConfirm={() => choice !== undefined && done(choice)}>
      <div class="move-list">
        {row(null, t('cloudStorage'), 0, true)}
        {rows.map(({ f, depth, enabled }) => row(f.id, folderName(f), depth + 1, enabled))}
      </div>
    </Sheet>
  );
}

// showShareLinkSheet: the link (already copied), how long it stays valid
// with Edit, then Copy / Confirm.
const shareUrl = tok => `https://shesayllc.com/file.html?s=${tok}`;
const two = n => String(n).padStart(2, '0');
function ShareLink({ tok, initialUntil, done }) {
  const [until, setUntil] = useState(initialUntil);
  const url = shareUrl(tok);
  const edit = async () => {
    const result = await sheet(close => <ExpiryPicker current={until} done={close} />);
    if (result === undefined) return;
    try {
      const res = await fetch(`${MEDIA}/api/share/${encodeURIComponent(tok)}/expiry`, {
        method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ until: result }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setUntil(result ? new Date(`${result}T00:00:00`) : null);
    } catch (e) { toast(t(cloudError(e))); }
  };
  const copy = () => navigator.clipboard?.writeText(url).then(() => toast(t('cloudShareLinkCopied'))).catch(() => {});
  return (
    <div class="sheet-backdrop" onClick={() => done()}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <h3 class="sheet-title">{t('cloudShareLinkTitle')}</h3>
        <div class="sheet-body">
          <p class="share-url">{url}</p>
          <div class="share-valid">
            <span>{until ? t('shareValidUntil', { date: `${two(until.getMonth() + 1)}/${two(until.getDate())}/${until.getFullYear()}` }) : t('shareValidForever')}</span>
            <button class="share-edit" onClick={edit}>{t('editAction')}</button>
          </div>
        </div>
        <div class="sheet-actions">
          <button class="sheet-cancel" onClick={copy}>{t('copy')}</button>
          <button class="sheet-confirm" onClick={() => done()}>{t('confirm')}</button>
        </div>
      </div>
    </div>
  );
}
// showShareExpiryPicker: "Set to never expire" or a day from today on;
// resolves null (permanent), 'YYYY-MM-DD', or undefined when cancelled.
function ExpiryPicker({ current, done }) {
  const d = new Date(); const today = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const start = current && current >= new Date(today) ? `${current.getFullYear()}-${two(current.getMonth() + 1)}-${two(current.getDate())}` : today;
  const [permanent, setPermanent] = useState(!current);
  const [day, setDay] = useState(start);
  return (
    <Sheet onClose={() => done(undefined)} onConfirm={() => done(permanent ? null : day)}>
      <ToggleTile label={t('shareValidPermanent')} on={permanent} onChange={setPermanent} />
      <input class={`share-date${permanent ? ' faded' : ''}`} type="date" min={today} max="2100-12-31" value={day}
        onInput={e => { if (e.currentTarget.value) { setDay(e.currentTarget.value); setPermanent(false); } }} />
    </Sheet>
  );
}

// media_usage.dart: older records may repeat a target; kinds come from the
// server in English; titles are post text without links and marks.
const uniqueUsage = rows => {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter(r => {
    const key = `${r?.kind || ''}\u0000${r?.item_id ?? r?.title ?? ''}`;
    if (!r || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const usageKind = kind => {
  switch (kind) {
    case 'Daily post': return t('dailyPostLabel');
    case 'Report': return t('report');
    case 'Publication': return t('publication');
    case 'Avatar': return t('usageAvatar');
    case 'Profile background': return t('profileBackground');
    case 'Group avatar': return t('usageGroupAvatar');
    case 'Group background': return t('roomBackground');
    case 'Group chat': return t('usageGroupChat');
    default: return kind || '';
  }
};
const plainUsageTitle = text => String(text || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S+/g, '')
  .replace(/<[^>]+>/g, '')
  .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
  .replace(/(\*\*|__|~~|\*|`)/g, '')
  .replace(/(^|\s)#{1,6}(?=\s|$)/g, ' ')
  .replace(/\s+/g, ' ').trim();
// cloudFileViewable without .docx, which a browser can't show; paid files
// never open in the browser.
const BROWSER_VIEWABLE = new Set(['pdf', 'txt', 'md', 'log', 'json', 'xml', 'html', 'htm', 'csv', 'tsv']);
const extOf = name => { const i = name.lastIndexOf('.'); return i < 0 ? '' : name.slice(i + 1).toLowerCase(); };
const viewable = f => f.bucket_id !== PAID_BUCKET && (isImage(f) || (f.kind === 'video' && !!f.public_url) || BROWSER_VIEWABLE.has(extOf(fileName(f))));

// showCloudFileUsage: tapping a file shows where it is used, with Preview
// (greyed for files the browser can't show).
function UsageSheet({ file, onClose }) {
  const image = isImage(file);
  const rows = uniqueUsage(file.__usage);
  const enabled = viewable(file);
  const preview = async () => {
    const win = window.open('', '_blank');
    onClose();
    try {
      const url = file.public_url || await signedUrl(file.bucket_id, file.object_path);
      if (win) { win.opener = null; win.location.href = url; }
    } catch (e) { win?.close(); toast(t(cloudError(e))); }
  };
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div class="usage-head">
          <h3 class="sheet-title">{image ? t('imageUsageRecord') : t('cloudFileUsageRecord')}</h3>
          <button class="usage-preview" disabled={!enabled} onClick={preview}>{t('previewAction')}</button>
        </div>
        {!rows.length
          ? <p class="usage-empty">{image ? t('imageNotUsed') : t('cloudFileNotUsed')}</p>
          : rows.map((r, i) => (
            <div class="usage-row" key={i}>
              <b>{usageKind(r.kind)}</b>
              <span>{plainUsageTitle(r.title)}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

// media_library_page.dart: space used, folders and files, with the app's
// FAB menu as the bottom bar. Paid items stay locked here.
export default function Cloud() {
  const me = useMe();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [folder, setFolder] = useState(null);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [naming, setNaming] = useState(null); // new folder name
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [usageOf, setUsageOf] = useState(null); // the file whose usage sheet is open
  const input = useRef(null);
  const fileInput = useRef(null);

  const reload = () => loadCloud().then(d => { setData(d); setFailed(false); }).catch(() => setFailed(true));
  useEffect(() => { reload(); }, []);

  if (failed && !data) return <p class="empty">{t('loadFailed')}</p>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;

  const folders = (data.folders || []).filter(f => (f.parent_id || null) === folder);
  const files = (data.files || []).filter(f => (f.folder_id || null) === folder);
  const path = [];
  for (let id = folder; id;) { const f = data.folders.find(x => x.id === id); if (!f) break; path.unshift(f); id = f.parent_id; }
  const used = Number(data.used_bytes || 0), quota = Number(data.quota_bytes || 0);
  const toggle = id => setPicked(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // Upload media: images and videos (uploadMedia).
  const upload = async e => {
    const list = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!list.length) return;
    setBusy(true);
    for (const file of list) {
      try { await uploadAny(file, folder); } catch (error) { toast(t(cloudError(error))); }
    }
    await reload();
    setBusy(false);
  };
  // Upload file: any file (images keep the image flow, videos stay playable).
  const uploadFiles = async e => {
    const list = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!list.length) return;
    setBusy(true);
    for (const file of list) {
      try { await uploadAny(file, folder); } catch (error) { toast(t(cloudError(error))); }
    }
    await reload();
    setBusy(false);
  };
  const addFolder = async () => {
    const name = (naming || '').trim();
    if (!name) return;
    setNaming(null); setBusy(true);
    try { await createFolder(name, folder); await reload(); } catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const selectable = f => f.system_key !== 'drafts';
  const tiled = f => isImage(f) || (f.kind === 'video' && f.public_url);
  const done = async message => { setPicked(new Set()); setManaging(false); await reload(); if (message) toast(t(message)); };
  const work = async (fn, message) => {
    setBusy(true);
    try { await fn(); await done(message); } catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const pickedFolderIds = [...picked].filter(id => data.folders.some(f => f.id === id));
  const pickedFiles = (data.files || []).filter(f => picked.has(f.id));
  const renameTarget = () => {
    if (picked.size !== 1) return null;
    const id = [...picked][0];
    const f = data.folders.find(x => x.id === id);
    if (f) return f.system_key ? null : { ...f, kind: 'folder' };
    const file = data.files.find(x => x.id === id);
    return file ? { ...file, kind: 'file' } : null;
  };
  const moveSelected = async () => {
    const blocked = new Set();
    const block = id => { if (blocked.has(id)) return; blocked.add(id); data.folders.filter(f => f.parent_id === id).forEach(f => block(f.id)); };
    pickedFolderIds.forEach(block);
    const target = await sheet(close => <FolderPicker folders={data.folders} blocked={blocked} done={close} />);
    if (target === undefined) return;
    await work(() => moveItems(pickedFiles.map(f => f.id), pickedFolderIds, target), 'movedIntoGroup');
  };
  const renameSelected = async () => {
    const target = renameTarget();
    if (!target) return;
    const current = target.kind === 'folder' ? folderName(target) : fileName(target);
    const values = await form({ title: t('renameAction'), fields: [{ value: current, max: target.kind === 'folder' ? 40 : 120 }] });
    const name = values?.[0];
    if (!name || name === current.trim()) return;
    await work(() => renameItem(target.kind, target.id, name), 'nameUpdated');
  };
  // Download to device: each selected file in turn, saved by the browser.
  const downloadSelected = async () => {
    const files = pickedFiles.filter(f => f.bucket_id !== PAID_BUCKET);
    setPicked(new Set()); setManaging(false);
    for (const f of files) {
      try {
        const url = f.public_url || await signedUrl(f.bucket_id, f.object_path);
        let href = url, temp = false;
        try { const res = await fetch(url); if (!res.ok) throw new Error(); href = URL.createObjectURL(await res.blob()); temp = true; } catch (_) {}
        const a = document.createElement('a');
        a.href = href; a.download = fileName(f); if (!temp) a.target = '_blank'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        if (temp) setTimeout(() => URL.revokeObjectURL(href), 60000);
      } catch (error) { toast(t(cloudError(error))); }
    }
  };
  const shareSelected = async () => {
    setBusy(true);
    let tok;
    try { tok = await share(pickedFiles.map(f => f.id), pickedFolderIds); } catch (error) { toast(t(cloudError(error))); setBusy(false); return; }
    setBusy(false); setPicked(new Set()); setManaging(false);
    navigator.clipboard?.writeText(shareUrl(tok)).then(() => toast(t('cloudShareLinkCopied'))).catch(() => {});
    let until = null;
    try { const { data: raw } = await sb.rpc('get_cloud_share_expiry', { p_token: tok }); if (raw) until = new Date(new Date(raw).getTime() - 86400000); } catch (_) {}
    await sheet(close => <ShareLink tok={tok} initialUntil={until} done={close} />);
    reload();
  };
  const deleteSelected = async () => {
    if (!(await ask({ title: t('permanentlyDelete'), message: t('cloudDeleteConfirm', { count: picked.size }), confirmLabel: t('delete'), danger: true }))) return;
    setBusy(true);
    try {
      const failedCount = await deleteItems(pickedFiles.map(f => f.id), pickedFolderIds);
      await done(failedCount > 0 ? 'deleteImageFailed' : 'deleted');
    } catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const confirmSelection = async () => {
    if (!picked.size) { toast(t('cloudSelectSomething')); return; }
    const action = await choose([
      { label: t('moveAction'), value: 'move' },
      { label: t('renameAction'), value: 'rename', disabled: !renameTarget() },
      { label: t('downloadToDevice'), value: 'download', disabled: !pickedFiles.some(f => f.bucket_id !== PAID_BUCKET) },
      { label: t('cloudShareFiles'), value: 'share' },
      { label: t('permanentlyDelete'), value: 'delete', danger: true },
    ]);
    if (action === 'move') moveSelected();
    else if (action === 'rename') renameSelected();
    else if (action === 'download') downloadSelected();
    else if (action === 'share') shareSelected();
    else if (action === 'delete') deleteSelected();
  };
  const inDrafts = path.some(f => f.system_key === 'drafts');
  const selectAll = () => setPicked(s => new Set([...s, ...folders.filter(selectable).map(f => f.id), ...files.map(f => f.id)]));
  // Search (GallerySearchResultsPage): matching files from every folder.
  const results = query ? (data.files || []).filter(f => matchesContentSearch({ ...f, file_name: fileName(f) }, query)) : null;
  const shownFolders = results ? [] : folders, shownFiles = results || files;

  return (
    <div class="cloud-page">
      <h1 class="page-title">{t('cloudStorageOf', { name: me?.nickname || '' })}</h1>
      <div class="cloud-quota">
        <Avatar url={me?.avatar_url} size={40} />
        <div class="cloud-quota-main">
          <div class="bar"><i style={{ width: `${quota ? Math.min(100, used / quota * 100) : 0}%` }} /></div>
          <div class="cloud-quota-text"><span>{formatBytes(used)} / {formatBytes(quota)}</span><span class="muted">{t('cloudFreePlan')}</span></div>
        </div>
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/*" multiple hidden onChange={upload} />
      <input ref={fileInput} type="file" multiple accept={FILE_ACCEPT} hidden onChange={uploadFiles} />
      {busy && <div class="cloud-busy"><span class="spinner small" />{t('uploadingMask')}</div>}
      {results && <div class="crumbs"><button onClick={() => setQuery('')}>{t('cloudStorage')}</button> / {query}</div>}
      {!results && path.length > 0 && (
        <div class="crumbs">
          <button onClick={() => setFolder(null)}>{t('cloudStorage')}</button>
          {path.map(f => <span key={f.id}> / <button onClick={() => setFolder(f.id)}>{folderName(f)}</button></span>)}
        </div>
      )}
      {shownFolders.map(f => (
        <div key={f.id} class="folder-row" onClick={() => (managing ? selectable(f) && toggle(f.id) : setFolder(f.id))}>
          {managing && <span class={`pick${picked.has(f.id) ? ' on' : ''}${selectable(f) ? '' : ' off'}`} />}
          <Icon name="folder" size={22} color="#9e9e9e" /><span>{folderName(f)}</span>
        </div>
      ))}
      {!shownFolders.length && !shownFiles.length && <p class="empty">{t('cloudEmptyFolder')}</p>}
      {/* One row style for every file, as the app's cloud rows (CloudFileRow):
          a 36px thumbnail (images, videos) or the file icon at the left, the
          name with "size · date" at the right. */}
      {shownFiles.map(f => {
        const locked = f.bucket_id === PAID_BUCKET;
        const created = f.created_at ? new Date(f.created_at) : null;
        const day = created && !isNaN(created) ? `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}` : '';
        return (
          <div key={f.id} class="cloud-row" onClick={() => (managing ? toggle(f.id) : setUsageOf(f))}>
            {tiled(f) && !locked
              ? <span class="cloud-row-thumb">{f.kind === 'video'
                ? <video src={`${f.public_url}#t=0.1`} preload="metadata" muted playsInline />
                : <img src={thumbOf(f)} alt="" loading="lazy" onError={e => { if (e.currentTarget.src !== f.public_url) e.currentTarget.src = f.public_url; }} />}</span>
              : <span class="cloud-row-icon"><Icon name={locked ? 'lock' : 'file'} size={30} color="#000" /></span>}
            <span class="cloud-row-text">
              <span class="cloud-row-name">{fileName(f)}</span>
              <span class="cloud-row-meta">{[formatBytes(f.size_bytes), day].filter(Boolean).join(' · ')}</span>
            </span>
            {/* Used somewhere: the app's purple check. */}
            {uniqueUsage(f.__usage).length > 0 && <span class="cloud-row-used"><Icon name="check" size={20} color="#bb69fb" /></span>}
            {managing && <span class={`pick${picked.has(f.id) ? ' on' : ''}`} />}
          </div>
        );
      })}
      {usageOf && <UsageSheet file={usageOf} onClose={() => setUsageOf(null)} />}
      {naming !== null && (
        <Sheet title={t('newGroupAction')} onClose={() => setNaming(null)} onConfirm={addFolder}>
          <input class="underline-input" autoFocus maxLength={40} value={naming} placeholder={t('cloudFolderNameHint')} onInput={e => setNaming(e.currentTarget.value)} />
        </Sheet>
      )}
      <FabBar
        upper={managing
          ? [
              { label: t('selectAllAction'), ext: true, onClick: selectAll },
              { label: t('confirm'), ext: true, disabled: busy, onClick: confirmSelection },
              { label: t('cancel'), ext: true, onClick: () => { setManaging(false); setPicked(new Set()); } },
            ]
          : [!inDrafts && !results && { label: t('newGroupAction'), onClick: () => setNaming('') }, { label: t('manage'), onClick: () => setManaging(true) }]}
        primary={[
          { label: t('uploadMedia'), disabled: busy, onClick: () => input.current.click() },
          { label: t('uploadFileAction'), disabled: busy, onClick: () => fileInput.current.click() },
          { label: t('search'), search: q => { setQuery(q); setPicked(new Set()); }, query },
        ]} />
    </div>
  );
}
