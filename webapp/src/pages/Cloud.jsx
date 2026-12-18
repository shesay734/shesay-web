import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';
import { Avatar } from '../components/Avatar.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { useMe } from '../components/Sidebars.jsx';
import { toast } from '../ui.js';
import { loadCloud, uploadImage, createFolder, deleteItems, cloudError, isImage, fileName, formatBytes, thumbOf, PAID_BUCKET } from '../cloud.js';

// l10n: cloudFolderShared drafts cloudFolderImages cloudFolderVideos cloudFolderDocuments cloudFolderOther report daily novel publication
const SYSTEM = { shared: 'cloudFolderShared', drafts: 'drafts', images: 'cloudFolderImages', videos: 'cloudFolderVideos', documents: 'cloudFolderDocuments', other: 'cloudFolderOther', 'drafts:report': 'report', 'drafts:daily': 'daily', 'drafts:novel': 'novel', 'drafts:publication': 'publication' };
export const folderName = f => (SYSTEM[f.system_key] ? t(SYSTEM[f.system_key]) : f.name || '');

// media_library_page.dart, kept to the essentials: space used, folders,
// files, Upload image, New folder and Delete. Paid items stay locked here.
export default function Cloud() {
  const me = useMe();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [folder, setFolder] = useState(null);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [naming, setNaming] = useState(null); // new folder name
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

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

  const upload = async e => {
    const list = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!list.length) return;
    setBusy(true);
    try {
      for (const file of list) {
        if (file.size > 20 * 1024 * 1024) { toast(t('cloudFileTooLarge')); continue; }
        await uploadImage(file, folder);
      }
      await reload();
    } catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const addFolder = async () => {
    const name = (naming || '').trim();
    if (!name) return;
    setNaming(null); setBusy(true);
    try { await createFolder(name, folder); await reload(); } catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const remove = async () => {
    setConfirmDelete(false); setBusy(true);
    const ids = [...picked];
    const folderIds = ids.filter(id => data.folders.some(f => f.id === id));
    try { await deleteItems(ids.filter(id => !folderIds.includes(id)), folderIds); toast(t('deleted')); setPicked(new Set()); setManaging(false); await reload(); }
    catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  const deletable = f => !f.system_key;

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
      <div class="cloud-tools">
        <button class="pill-btn" disabled={busy || managing} onClick={() => input.current.click()}>{t('uploadImage')}</button>
        <button class="pill-btn ghost" disabled={busy || managing} onClick={() => setNaming('')}>{t('newGroupAction')}</button>
        <span class="spacer" />
        {managing
          ? <><button class="link" onClick={() => { setManaging(false); setPicked(new Set()); }}>{t('cancel')}</button>
              <button class="link danger" disabled={!picked.size || busy} onClick={() => setConfirmDelete(true)}>{t('delete')}</button></>
          : <button class="link" onClick={() => setManaging(true)}>{t('manage')}</button>}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={upload} />
      </div>
      {busy && <div class="cloud-busy"><span class="spinner small" />{t('uploadingMask')}</div>}
      {path.length > 0 && (
        <div class="crumbs">
          <button onClick={() => setFolder(null)}>{t('cloudStorage')}</button>
          {path.map(f => <span key={f.id}> / <button onClick={() => setFolder(f.id)}>{folderName(f)}</button></span>)}
        </div>
      )}
      {folders.map(f => (
        <div key={f.id} class="folder-row" onClick={() => (managing ? deletable(f) && toggle(f.id) : setFolder(f.id))}>
          {managing && <span class={`pick${picked.has(f.id) ? ' on' : ''}${deletable(f) ? '' : ' off'}`} />}
          <Icon name="folder" size={22} color="#9e9e9e" /><span>{folderName(f)}</span>
        </div>
      ))}
      {!folders.length && !files.length && <p class="empty">{t('cloudEmptyFolder')}</p>}
      <div class="cloud-grid">
        {files.filter(isImage).map(f => {
          const locked = f.bucket_id === PAID_BUCKET;
          return (
            <div key={f.id} class={`cloud-tile${locked ? ' locked' : ''}`} onClick={() => managing && toggle(f.id)}>
              {locked ? <Icon name="lock" size={22} color="#9e9e9e" /> : <img src={thumbOf(f)} alt="" loading="lazy" onError={e => { if (e.currentTarget.src !== f.public_url) e.currentTarget.src = f.public_url; }} />}
              {managing && <span class={`pick${picked.has(f.id) ? ' on' : ''}`} />}
            </div>
          );
        })}
      </div>
      {files.filter(f => !isImage(f)).map(f => (
        <div key={f.id} class="file-row" onClick={() => managing && toggle(f.id)}>
          {managing && <span class={`pick${picked.has(f.id) ? ' on' : ''}`} />}
          <Icon name="file" size={22} color="#9e9e9e" /><span class="file-name">{fileName(f)}</span><span class="muted">{formatBytes(f.size_bytes)}</span>
        </div>
      ))}
      {naming !== null && (
        <Sheet title={t('newGroupAction')} onClose={() => setNaming(null)} onConfirm={addFolder}>
          <input class="underline-input" autoFocus maxLength={40} value={naming} placeholder={t('cloudFolderNameHint')} onInput={e => setNaming(e.currentTarget.value)} />
        </Sheet>
      )}
      {confirmDelete && <Sheet title={t('delete')} onClose={() => setConfirmDelete(false)} onConfirm={remove}><p class="sheet-text">{t('cloudDeleteConfirm', { count: picked.size })}</p></Sheet>}
    </div>
  );
}
