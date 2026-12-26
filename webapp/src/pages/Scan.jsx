import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session } from '../sb.js';
import { toast } from '../ui.js';
import { go } from '../router.js';
import { Icon } from '../icons.jsx';
import { Sheet } from '../components/Sheet.jsx';
import { sheet } from '../components/dialogs.jsx';

// scan_page.dart: the camera reads QR codes (or a picture from the
// gallery button). A publication invite asks to join, then opens the
// publication; anything else is copied and shown.
// l10n: scan gallery opFailed thisPublicationLabel ownerInfoLoadFailed inviteInfoLoadFailed confirmJoinPublicationTitle ownerLabel joinAsManagerNote joinAsEditorNote applyJoin
// l10n: signInThenRescan joinedAsAdmin joinedSubmissionList inviteExpired removedFromPublicationCannotRejoin joinInviteFailed networkFailedTryLater invalidInviteQr
let jsqr = null;
const loadJsQR = async () => (jsqr ||= (await import('jsqr')).default);

async function decode(source, canvas) {
  const w = source.videoWidth || source.width, h = source.videoHeight || source.height;
  if (!w || !h) return null;
  if ('BarcodeDetector' in window) {
    try {
      const found = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(source);
      if (found.length) return found[0].rawValue;
      return null;
    } catch (_) { /* fall back to jsQR */ }
  }
  const scale = Math.min(1, 800 / Math.max(w, h));
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return (await loadJsQR())(img.data, img.width, img.height)?.data || null;
}

async function confirmInvite(token) {
  let title = t('thisPublicationLabel'), owner = t('ownerInfoLoadFailed'), type = 'contributor';
  const { data, error } = await sb.rpc('get_publication_invite_preview', { invite_token: token });
  if (error) { toast(t(error.code === '22023' ? 'inviteExpired' : 'inviteInfoLoadFailed')); return false; }
  const bundle = data && typeof data === 'object' ? data : {};
  type = bundle.invite_type || type;
  const pub = bundle.publication && typeof bundle.publication === 'object' ? bundle.publication : bundle;
  if (String(pub.title || '').trim()) title = pub.title;
  owner = String(pub.author_name || '').trim() ? pub.author_name : bundle.author?.nickname || owner;
  return sheet(done => (
    <Sheet title={t('confirmJoinPublicationTitle')} confirmLabel={t('applyJoin')} onClose={() => done(false)} onConfirm={() => done(true)}>
      <p class="sheet-text"><strong>{title}</strong></p>
      <p class="sheet-text">{t('ownerLabel', { name: owner })}</p>
      <p class="sheet-text">{t(type === 'administrator' ? 'joinAsManagerNote' : 'joinAsEditorNote')}</p>
    </Sheet>
  ));
}

export default function Scan() {
  const video = useRef(null), canvas = useRef(null), input = useRef(null);
  const busy = useRef(false);

  async function handle(raw) {
    if (!raw || busy.current) return;
    busy.current = true;
    try {
      if (raw.startsWith('shesay://publication-invite')) {
        let params;
        try { params = new URL(raw).searchParams; } catch (_) { params = new URLSearchParams(raw.split('?')[1] || ''); }
        const token = params.get('token'), publicationId = params.get('publication_id');
        if (!session()) { toast(t('signInThenRescan')); return; }
        if (!token) { toast(t('invalidInviteQr')); return; }
        if (!publicationId || !(await confirmInvite(token))) return;
        const { data, error } = await sb.rpc('accept_publication_invite', { invite_token: token });
        if (error) {
          const m = String(error.message || '').toLowerCase();
          toast(t(error.code === '22023' || m.includes('expired') ? 'inviteExpired' : error.code === '42501' ? 'removedFromPublicationCannotRejoin' : error.code ? 'joinInviteFailed' : 'networkFailedTryLater'));
          return;
        }
        toast(t(data === 'administrator' ? 'joinedAsAdmin' : 'joinedSubmissionList'));
        go(`/publication/${encodeURIComponent(publicationId)}`);
        return;
      }
      try { await navigator.clipboard.writeText(raw); } catch (_) {}
      toast(raw);
    } finally {
      setTimeout(() => { busy.current = false; }, 1500);
    }
  }

  useEffect(() => {
    let stream = null, stopped = false, timer = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) { stream.getTracks().forEach(tr => tr.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        const loop = async () => {
          if (stopped) return;
          if (!busy.current) { try { const value = await decode(video.current, canvas.current); if (value) await handle(value); } catch (_) {} }
          timer = setTimeout(loop, 250);
        };
        loop();
      } catch (_) { /* no camera: the gallery button still reads pictures */ }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach(tr => tr.stop()); };
  }, []);

  const pick = async e => {
    const file = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const value = await decode(bitmap, canvas.current);
      if (!value) { toast(t('opFailed')); return; }
      await handle(value);
    } catch (_) { toast(t('opFailed')); }
  };

  return (
    <div class="scan-page">
      <video ref={video} class="scan-video" muted playsInline />
      <canvas ref={canvas} hidden />
      <div class="scan-head">{t('scan')}</div>
      <div class="scan-frame" aria-hidden="true" />
      <button class="scan-gallery" title={t('gallery')} aria-label={t('gallery')} onClick={() => input.current.click()}><Icon name="image" size={23} color="#000" /></button>
      <input ref={input} type="file" accept="image/*" hidden onChange={pick} />
    </div>
  );
}
