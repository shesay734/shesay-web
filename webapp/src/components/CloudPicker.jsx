import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Sheet } from './Sheet.jsx';
import { toast } from '../ui.js';
import { loadCloud, uploadImage, cloudError, isImage, thumbOf, PAID_BUCKET } from '../cloud.js';

// showUserMediaPicker: choose images from Cloud Service (or upload one).
export function CloudPicker({ max = 1, onClose, onPick }) {
  const [files, setFiles] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const reload = () => loadCloud().then(d => setFiles((d.files || []).filter(f => isImage(f) && f.bucket_id !== PAID_BUCKET && f.public_url))).catch(() => setFiles([]));
  useEffect(() => { reload(); }, []);
  const toggle = url => setPicked(p => (p.includes(url) ? p.filter(x => x !== url) : max === 1 ? [url] : p.length < max ? [...p, url] : p));
  const upload = async e => {
    const file = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { toast(t('cloudFileTooLarge')); return; }
    setBusy(true);
    try { const f = await uploadImage(file, null); await reload(); if (f?.public_url) toggle(f.public_url); }
    catch (error) { toast(t(cloudError(error))); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('cloudStorage')} onClose={onClose} onConfirm={() => picked.length && onPick(picked)}>
      <div class="picker-tools">
        <button class="pill-btn ghost" disabled={busy} onClick={() => input.current.click()}>{t('uploadImage')}</button>
        {busy && <span class="spinner small" />}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={upload} />
      </div>
      {!files ? <div class="page-loading small"><span class="spinner" /></div>
        : !files.length ? <p class="empty small">{t('cloudEmptyFolder')}</p>
        : <div class="cloud-grid picker">{files.map(f => (
            <div key={f.id} class="cloud-tile" onClick={() => toggle(f.public_url)}>
              <img src={thumbOf(f)} alt="" loading="lazy" onError={e => { if (e.currentTarget.src !== f.public_url) e.currentTarget.src = f.public_url; }} />
              <span class={`pick${picked.includes(f.public_url) ? ' on' : ''}`} />
            </div>))}</div>}
    </Sheet>
  );
}
