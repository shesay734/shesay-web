import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { thumbUrl, currentUrl, mediaView, verdictKnown, onVerdicts } from '../media.js';
import { layoutGallery } from '../markdown.js';
import { listRatio } from '../listPreview.js';

// Width / height of the pictures seen so far (ImageSizeCache).
const ratios = new Map();
export const ratioOf = url => ratios.get(url);

function Tile({ url, onLoad }) {
  const thumb = thumbUrl(url);
  const [src, setSrc] = useState(thumb || currentUrl(url));
  // Nothing is drawn until the picture's review status is known, so one
  // others may not see never shows for a moment.
  if (!verdictKnown(url)) return <div class="mg-tile" />;
  return (
    <div class="mg-tile">
      <img src={src} alt="" loading="lazy" decoding="async"
        onLoad={e => onLoad && onLoad(e.currentTarget)}
        onError={() => { if (src !== currentUrl(url)) setSrc(currentUrl(url)); }} />
      {mediaView(url) === 'marked' && <span class="violation-mark inside">!</span>}
    </div>
  );
}

// A swipe block, as in the post (its taps open the row's post).
function Swipe({ urls }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    box.current.dataset.urls = JSON.stringify(urls);
    layoutGallery(box.current);
  }, [urls.join('|')]);
  return <div class="gallery mg-swipe" data-layout="swipe" ref={box} />;
}

// widgets/post_media_grid.dart, StyledImages(preview): one picture at its own
// shape, two side by side, three as a big one beside two; every collage 16:9.
// `onRatio`: the single picture's shape is known now.
export function MediaGrid({ urls, layout = 'vertical', onRatio }) {
  const [, bump] = useState(0);
  const known = urls.every(verdictKnown);
  useEffect(() => (known ? undefined : onVerdicts(() => bump(n => n + 1))), [known]);
  if (layout === 'swipe') return known ? <Swipe urls={urls} /> : <div class="gallery-swipe" />;
  const shown = urls.slice(0, 3);
  if (shown.length === 1) {
    const [url] = shown;
    return (
      <div class="mg-frame" style={{ aspectRatio: layout === 'collage' ? '16 / 9' : String(listRatio(ratios.get(url) || 1)) }}>
        <Tile key={url} url={url} onLoad={img => {
          if (ratios.has(url) || !img.naturalHeight) return;
          ratios.set(url, img.naturalWidth / img.naturalHeight);
          bump(n => n + 1);
          onRatio?.();
        }} />
      </div>
    );
  }
  if (shown.length === 2) return <div class="mg-frame mg-two">{shown.map(url => <Tile key={url} url={url} />)}</div>;
  return (
    <div class="mg-frame mg-three">
      <Tile key={shown[0]} url={shown[0]} />
      <div class="mg-col"><Tile key={shown[1]} url={shown[1]} /><Tile key={shown[2]} url={shown[2]} /></div>
    </div>
  );
}
