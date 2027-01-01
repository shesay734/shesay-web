import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { Icon } from '../icons.jsx';
import { pendingUploads } from '../pendingUploads.js';
import { uploadPicked } from './cloudUpload.jsx';
import { CLOUD_TABS, CloudTile, CloudRow, UploadTile, UploadRow, folderName, isCloudMedia, useUploads } from './cloudItems.jsx';
import { loadCloud, share, shareMarkdown, cloudError, isImage, fileName, PAID_BUCKET, FILE_ACCEPT } from '../cloud.js';

const IMAGES = 'image/png,image/jpeg,image/gif,image/webp';

// showCloudStoragePicker: the Cloud Service sheet for inserting content.
// `only`: 'images', 'media' (videos too), or anything: documents, other files
// and folders become share links. `max`: how many can be picked. `allowed`:
// the only pictures that can be used (a language version uses the original's).
// What is uploaded here is picked at once and can be inserted while it is on
// its way. onPick gets [{ url, video, name } | { markdown, name }].
export function CloudPicker({ only = null, max = 0, allowed = null, onClose, onPick }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState(0);
  const [folder, setFolder] = useState(null);
  const [picked, setPicked] = useState([]); // 'f:<file>' 'd:<folder>' 'u:<upload>', in the order picked
  const [inserting, setInserting] = useState(false);
  const started = useRef(new Map()); // uploads started in this sheet, by id
  const mediaInput = useRef(null), fileInput = useRef(null);
  useUploads();
  const reload = () => loadCloud().then(d => {
    // Private folders and what is in them can't be inserted.
    const hidden = new Set((d.folders || []).filter(f => f.is_private).map(f => f.id));
    for (let grew = true; grew;) { grew = false; for (const f of d.folders || []) if (!hidden.has(f.id) && hidden.has(f.parent_id)) { hidden.add(f.id); grew = true; } }
    setData({ ...d, folders: (d.folders || []).filter(f => !hidden.has(f.id)), files: (d.files || []).filter(f => !hidden.has(f.folder_id)) });
  }).catch(() => setData(d => d || { folders: [], files: [] }));
  useEffect(() => { reload(); }, []);

  const files = data?.files || [], folders = data?.folders || [];
  const listed = new Set(files.map(f => f.id));
  // An upload keeps its tile until its file is in the list.
  const uploads = [...new Set([...pendingUploads(), ...[...started.current.values()].filter(u => u.row && !listed.has(u.row.id)).reverse()])];
  const keyOf = f => { const u = [...started.current.values()].find(x => x.row?.id === f.id); return u ? `u:${u.id}` : `f:${f.id}`; };
  const full = max > 0 && picked.length >= max;
  const usable = f => f.compliance !== 'noncompliant' && f.frozen !== true && f.bucket_id !== PAID_BUCKET;
  const canPick = (key, right) => !inserting && right && (picked.includes(key) || !full || max === 1);
  const fileOk = f => usable(f) && (isImage(f) ? !allowed || allowed.has(f.public_url) || started.current.has(keyOf(f).slice(2)) : !only || (only === 'media' && f.kind === 'video'));
  const uploadOk = u => u.kind === 'photo' || (u.kind === 'video' ? only !== 'images' : !only);
  const toggle = key => setPicked(p => (p.includes(key) ? p.filter(x => x !== key) : max === 1 ? [key] : [...p, key]));
  const mark = (key, ok) => ok && <span class={`pick check${picked.includes(key) ? ' on' : ''}`} />;

  const upload = async e => {
    const list = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!list.length) return;
    const quota = Number(data?.quota_bytes || 0);
    await uploadPicked(list, {
      folder: tab === 2 ? folder : null,
      freeBytes: quota ? Math.max(0, quota - Number(data.used_bytes || 0)) : Infinity,
      onJump: id => { setTab(2); setFolder(id); },
      onStarted: uploads => {
        uploads.forEach(u => started.current.set(u.id, u));
        const keys = uploads.filter(uploadOk).map(u => `u:${u.id}`);
        setPicked(p => (max === 1 ? keys.slice(-1) : max ? [...p, ...keys].slice(0, max) : [...p, ...keys]));
      },
    });
    // What could not be sent is no longer there to insert.
    setPicked(p => p.filter(key => { const u = key.startsWith('u:') && started.current.get(key.slice(2)); return !u || u.row || u.running; }));
    reload();
  };

  const insert = async () => {
    if (!picked.length || inserting) return;
    setInserting(true);
    try {
      const out = [];
      for (const key of picked) {
        const id = key.slice(2);
        if (key[0] === 'u') {
          const u = started.current.get(id) || uploads.find(x => x.id === id);
          if (!u) continue;
          u.inserted = true;
          if (u.kind !== 'file') { out.push({ url: u.url, video: u.kind === 'video', name: u.name }); continue; }
          // Stored a moment ago, before it was known that its link is used.
          if (u.row) await share([u.row.id], [], { token: u.shareToken, forText: true });
          out.push({ markdown: shareMarkdown(u.shareToken, u.name, false), name: u.name });
          continue;
        }
        if (key[0] === 'd') {
          const f = folders.find(x => x.id === id);
          if (f) out.push({ markdown: shareMarkdown(await share([], [id], { forText: true }), folderName(f), true), name: folderName(f) });
          continue;
        }
        const f = files.find(x => x.id === id);
        if (!f) continue;
        if (isCloudMedia(f) && f.public_url) out.push({ url: f.public_url, video: f.kind === 'video', name: fileName(f) });
        else out.push({ markdown: shareMarkdown(await share([id], [], { forText: true }), fileName(f), false), name: fileName(f) });
      }
      onPick(out);
    } catch (error) { toast(t(cloudError(error))); setInserting(false); }
  };

  const path = [];
  for (let id = folder; id;) { const f = folders.find(x => x.id === id); if (!f) break; path.unshift(f); id = f.parent_id; }
  const photos = files.filter(isCloudMedia), documents = files.filter(f => f.kind === 'document');
  const inFolder = tab === 2 ? files.filter(f => (f.folder_id || null) === folder) : documents;
  const shownFolders = tab === 2 ? folders.filter(f => (f.parent_id || null) === folder) : [];
  const tileUploads = uploads.filter(u => u.kind !== 'file');
  const rowUploads = uploads.filter(u => (tab === 2 ? (u.folderId || null) === folder : u.kind === 'file'));
  const uploadProps = u => { const key = `u:${u.id}`, ok = canPick(key, uploadOk(u)); return { key, upload: u, onClick: () => ok && toggle(key), children: mark(key, ok) }; };
  const fileProps = f => { const key = keyOf(f), ok = canPick(key, fileOk(f)); return { key, file: f, class: ok ? '' : 'off', onClick: () => ok && toggle(key), children: mark(key, ok) }; };
  const icon = (name, label, disabled, input) => <button type="button" class="cloud-sheet-icon" title={label} aria-label={label} disabled={disabled} onClick={() => input.current.click()}><Icon name={name} size={24} /></button>;

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet cloud-sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div class="cloud-sheet-head">
          <h3>{t('cloudStorage')}</h3>
          {icon('addPhotoAlternateOutlined', t(only === 'images' ? 'uploadImage' : 'uploadMedia'), inserting, mediaInput)}
          {icon('uploadFileOutlined', t('uploadFileAction'), inserting || !!only, fileInput)}
        </div>
        <input ref={mediaInput} type="file" accept={only === 'images' ? IMAGES : `${IMAGES},video/*`} multiple={max !== 1} hidden onChange={upload} />
        <input ref={fileInput} type="file" accept={FILE_ACCEPT} multiple={max !== 1} hidden onChange={upload} />
        <nav class="tabs cloud-tabs">{CLOUD_TABS.map((label, i) => <button key={label} class={tab === i ? 'on' : ''} onClick={() => setTab(i)}>{t(label)}</button>)}</nav>
        <div class="cloud-sheet-list">
          {!data ? <div class="page-loading small"><span class="spinner" /></div> : <>
            {tab === 0 && (photos.length || tileUploads.length
              ? <div class="cloud-grid">{tileUploads.map(u => <UploadTile {...uploadProps(u)} />)}{photos.map(f => <CloudTile {...fileProps(f)} />)}</div>
              : <p class="empty small">{t('galleryStillEmpty')}</p>)}
            {tab === 2 && path.length > 0 && (
              <div class="crumbs">
                <button onClick={() => setFolder(null)}>{t('cloudStorage')}</button>
                {path.map(f => <span key={f.id}> / <button onClick={() => setFolder(f.id)}>{folderName(f)}</button></span>)}
              </div>
            )}
            {shownFolders.map(f => {
              const key = `d:${f.id}`, ok = canPick(key, !only && f.system_key !== 'drafts');
              return (
                <div key={key} class="folder-row" onClick={() => setFolder(f.id)}>
                  <Icon name="folder" size={22} color="#9e9e9e" /><span class="file-name">{folderName(f)}</span>
                  {ok && <span class={`pick check${picked.includes(key) ? ' on' : ''}`} onClick={e => { e.stopPropagation(); toggle(key); }} />}
                </div>
              );
            })}
            {tab !== 0 && rowUploads.map(u => <UploadRow {...uploadProps(u)} />)}
            {tab !== 0 && inFolder.map(f => <CloudRow {...fileProps(f)} />)}
            {tab !== 0 && !shownFolders.length && !rowUploads.length && !inFolder.length && <p class="empty small">{t(tab === 1 ? 'cloudNoDocuments' : 'cloudEmptyFolder')}</p>}
          </>}
        </div>
        <button type="button" class="sheet-confirm cloud-sheet-insert" disabled={!picked.length || inserting} onClick={insert}>{t('insert')}</button>
      </div>
    </div>
  );
}
