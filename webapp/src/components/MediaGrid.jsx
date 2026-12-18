import { useEffect, useState } from 'preact/hooks';
import { thumbUrl, currentUrl, isVideoUrl, mediaView, verdictKnown, onVerdicts } from '../media.js';

// widgets/post_media_grid.dart: one picture at its shape (0.618–1.618), two
// side by side at 16:9, three as a big one beside two (220 px high).
function Tile({ url, onLoad }) {
  const thumb = thumbUrl(url);
  const [src, setSrc] = useState(thumb || currentUrl(url));
  const view = mediaView(url);
  if (isVideoUrl(url)) {
    return <div class="mg-tile"><video src={`${currentUrl(url)}#t=0.1`} muted playsInline preload="metadata" /><span class="mg-play" /></div>;
  }
  return (
    <div class="mg-tile">
      <img src={src} alt="" loading="lazy" decoding="async"
        onLoad={e => onLoad && onLoad(e.currentTarget)}
        onError={() => { if (src !== currentUrl(url)) setSrc(currentUrl(url)); }} />
      {view === 'marked' && <span class="violation-mark inside">!</span>}
    </div>
  );
}

export function MediaGrid({ urls }) {
  // Nothing is drawn until the pictures' review status is known, so a
  // picture others may not see never shows for a moment.
  const [, bump] = useState(0);
  const known = urls.every(verdictKnown);
  useEffect(() => (known ? undefined : onVerdicts(() => bump(n => n + 1))), [known]);
  const [ratio, setRatio] = useState(1);
  if (!known) return null;
  const shown = urls.filter(u => mediaView(u) !== 'hidden').slice(0, 3);
  if (!shown.length) return null;
  if (shown.length === 1) {
    const video = isVideoUrl(shown[0]);
    return (
      <div class="mg-frame" style={{ aspectRatio: video ? '16 / 9' : String(ratio) }}>
        <Tile url={shown[0]} onLoad={img => setRatio(Math.min(Math.max(img.naturalWidth / Math.max(img.naturalHeight, 1), 0.618), 1 / 0.618))} />
      </div>
    );
  }
  if (shown.length === 2) {
    return <div class="mg-frame mg-two"><Tile url={shown[0]} /><Tile url={shown[1]} /></div>;
  }
  return (
    <div class="mg-frame mg-three">
      <Tile url={shown[0]} />
      <div class="mg-col"><Tile url={shown[1]} /><Tile url={shown[2]} /></div>
    </div>
  );
}
