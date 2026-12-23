import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';
import { Sheet } from './Sheet.jsx';
import { toast } from '../ui.js';
import { uploadPicked } from './cloudUpload.jsx';
import { loadCloud, share, shareMarkdown, cloudError, isImage, fileName, formatBytes, thumbOf, PAID_BUCKET, FILE_ACCEPT } from '../cloud.js';
import { folderName } from '../pages/Cloud.jsx';

// Insert file (post_editor_tools.dart insertFile + showCloudStoragePicker):
// images and videos go in as pictures, other files and folders as share
// links. Paid items are never offered. Group chat (tea_room_chat_page.dart)
// picks one item (max) and puts videos in as video tokens (CloudPick.video).
export function CloudFilePicker({ onClose, onPick, max = 0, videoTokens = false }) {
  const [data, setData] = useState(null);
  const [folder, setFolder] = useState(null);
  const [picked, setPicked] = useState([]); // [{id, folder}]
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const reload = () => loadCloud().then(setData).catch(() => setData({ folders: [], files: [] }));
  useEffect(() => { reload(); }, []);

  const all = (data?.files || []).filter(f => f.bucket_id !== PAID_BUCKET);
  const folders = (data?.folders || []).filter(f => (f.parent_id || null) === folder);
  const files = all.filter(f => (f.folder_id || null) === folder);
  const media = f => (isImage(f) || f.kind === 'video') && f.public_url;
  const has = id => picked.some(p => p.id === id);
  const toggle = (id, isFolder) => setPicked(p => (p.some(x => x.id === id) ? p.filter(x => x.id !== id) : max === 1 ? [{ id, folder: isFolder }] : max && p.length >= max ? p : [...p, { id, folder: isFolder }]));
  const path = [];
  for (let id = folder; id;) { const f = data?.folders.find(x => x.id === id); if (!f) break; path.unshift(f); id = f.parent_id; }

  const upload = async e => {
    const list = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!list.length) return;
    // The app's upload steps (duplicate check, compress question).
    const stored = await uploadPicked(list, { folder, onJump: setFolder, onBusy: setBusy });
    const added = stored.filter(f => f?.id).map(f => ({ id: f.id, folder: false }));
    await reload();
    setPicked(p => (max ? [...p, ...added].slice(-max) : [...p, ...added]));
    setBusy(false);
  };

  const confirm = async () => {
    if (!picked.length || busy) return;
    setBusy(true);
    try {
      const out = [];
      for (const p of picked) {
        if (p.folder) {
          const f = data.folders.find(x => x.id === p.id);
          out.push(shareMarkdown(await share([], [p.id]), folderName(f), true));
          continue;
        }
        const f = all.find(x => x.id === p.id);
        if (!f) continue;
        if (media(f)) out.push(videoTokens && f.kind === 'video' ? `<!--video:${f.public_url}-->` : `![](${f.public_url})`);
        else out.push(shareMarkdown(await share([f.id], []), fileName(f), false));
      }
      onPick(out);
    } catch (error) { toast(t(cloudError(error))); setBusy(false); }
  };

  return (
    <Sheet title={t('cloudStorage')} onClose={onClose} onConfirm={confirm}>
      <div class="picker-tools">
        <button class="pill-btn ghost" disabled={busy} onClick={() => input.current.click()}>{t('uploadFileAction')}</button>
        {busy && <span class="spinner small" />}
        <input ref={input} type="file" multiple accept={FILE_ACCEPT} hidden onChange={upload} />
      </div>
      {!data ? <div class="page-loading small"><span class="spinner" /></div> : <>
        {path.length > 0 && (
          <div class="crumbs">
            <button onClick={() => setFolder(null)}>{t('cloudStorage')}</button>
            {path.map(f => <span key={f.id}> / <button onClick={() => setFolder(f.id)}>{folderName(f)}</button></span>)}
          </div>
        )}
        {folders.map(f => (
          <div key={f.id} class="folder-row" onClick={() => setFolder(f.id)}>
            <Icon name="folder" size={22} color="#9e9e9e" /><span class="file-name">{folderName(f)}</span>
            <span class={`pick end${has(f.id) ? ' on' : ''}${f.system_key ? ' off' : ''}`} onClick={e => { e.stopPropagation(); if (!f.system_key) toggle(f.id, true); }} />
          </div>
        ))}
        {!folders.length && !files.length && <p class="empty small">{t('cloudEmptyFolder')}</p>}
        <div class="cloud-grid picker">{files.filter(media).map(f => (
          <div key={f.id} class="cloud-tile" onClick={() => toggle(f.id, false)}>
            {isImage(f)
              ? <img src={thumbOf(f)} alt="" loading="lazy" onError={e => { if (e.currentTarget.src !== f.public_url) e.currentTarget.src = f.public_url; }} />
              : <video src={`${f.public_url}#t=0.1`} preload="metadata" muted playsInline />}
            <span class={`pick${has(f.id) ? ' on' : ''}`} />
          </div>))}</div>
        {files.filter(f => !media(f)).map(f => (
          <div key={f.id} class="file-row" onClick={() => toggle(f.id, false)}>
            <Icon name="file" size={22} color="#9e9e9e" /><span class="file-name">{fileName(f)}</span><span class="muted">{formatBytes(f.size_bytes)}</span>
            <span class={`pick end${has(f.id) ? ' on' : ''}`} />
          </div>
        ))}
      </>}
    </Sheet>
  );
}
