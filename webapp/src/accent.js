// The colour a profile background fades into (forum_accent.dart): the
// member's own Profile color (item 358) or the colour most of the picture
// has, judged dark or light the same way, so the text on it can turn white.

const known = new Map(); // picture → { color, dark } read earlier

export function hexColor(value) {
  const m = /^#?([0-9a-f]{6})$/i.exec((value || '').trim());
  return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null;
}

function judge([r, g, b]) {
  const hex = '#' + [r, g, b].map(c => c.toString(16).padStart(2, '0')).join('');
  return { color: hex, dark: (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5 };
}

function hsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, max ? d / max : 0, max / 255];
}

// ForumAccentCache.dominantColor: pixels grouped by hue, or as dark / grey
// / light; neighbouring hues count together; the largest group's average.
function dominantColor(img) {
  const scale = Math.min(1, 64 / Math.min(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const HUES = 12, GROUPS = HUES + 3;
  const count = new Array(GROUPS).fill(0), sums = Array.from({ length: GROUPS }, () => [0, 0, 0]);
  for (let i = 0; i < px.length; i += 4) {
    // Transparent parts are read over white, not as black.
    const white = 255 - px[i + 3];
    const rgb = [0, 1, 2].map(c => Math.min(255, px[i + c] + white));
    const [hue, sat, val] = hsv(...rgb);
    const group = val < 0.2 ? HUES : sat < 0.12 ? (val < 0.75 ? HUES + 1 : HUES + 2) : Math.floor(hue / 360 * HUES) % HUES;
    count[group]++;
    for (let c = 0; c < 3; c++) sums[group][c] += rgb[c];
  }
  const members = g => (g >= HUES ? [g] : [(g + HUES - 1) % HUES, g, (g + 1) % HUES]);
  const size = g => members(g).reduce((t, m) => t + count[m], 0);
  let best = 0;
  for (let g = 1; g < GROUPS; g++) if (size(g) > size(best)) best = g;
  const total = size(best);
  if (!total) return [255, 255, 255];
  return [0, 1, 2].map(c => Math.round(members(best).reduce((t, m) => t + sums[m][c], 0) / total));
}

// Resolves once the picture has loaded: { color, dark } (color null when
// the picture can't be read), or null when it can't be shown at all.
export function profileAccent(url, profileColor) {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve(null);
    img.onload = () => {
      const chosen = hexColor(profileColor);
      if (chosen) return resolve(judge(chosen));
      if (known.has(url)) return resolve(known.get(url));
      let accent = { color: null, dark: false };
      try { accent = judge(dominantColor(img)); known.set(url, accent); } catch { /* unreadable: no fade */ }
      resolve(accent);
    };
    img.src = url;
  });
}
