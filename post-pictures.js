// A post's pictures keep their place in the text, for the web app and the
// shared post page. While one loads its place is held; when the connection
// fails it is asked for again. Only a picture the server says is gone is
// left out.
globalThis.SheSayPictures = (() => {
  const WAITS = [1000, 3000, 8000, 20000];
  const gone = url => fetch(url, { method: 'HEAD' }).then(r => [403, 404, 410].includes(r.status), () => false);
  const keep = (node, leaveOut) => {
    const url = node.getAttribute('src');
    const image = node.tagName === 'IMG';
    let tries = 0;
    const loaded = () => node.classList.remove('loading');
    const failed = async () => {
      if (await gone(url)) { leaveOut(); return; }
      setTimeout(() => { if (node.isConnected) node.setAttribute('src', url); }, WAITS[Math.min(tries++, WAITS.length - 1)]);
    };
    node.addEventListener('error', failed);
    if (!image) return;
    node.addEventListener('load', loaded);
    if (!node.complete) node.classList.add('loading');
    else if (!node.naturalWidth && node.currentSrc) { node.classList.add('loading'); failed(); }
  };
  return { keep };
})();
