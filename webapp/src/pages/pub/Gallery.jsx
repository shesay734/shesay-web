import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { currentUrl } from '../../media.js';
import { Avatar } from '../../components/Avatar.jsx';
import { Icon } from '../../icons.jsx';
import { PubBar } from '../../components/PubBar.jsx';
import { canContribute } from '../../publication.js';
import { CloudPicker } from '../../components/CloudPicker.jsx';
import { Sheet } from '../../components/Sheet.jsx';
import { toast } from '../../ui.js';
import { sheet } from '../../components/dialogs.jsx';

// publication_gallery_page.dart: the cover page (cover, title, author,
// Start reading, introduction), then the images, one page at a time
// (horizontal) or one under another (vertical). Paid images never reach a
// browser, so they show the locked notice.
const PAGE = 18;
const paid = img => img.is_locked === true || img.is_paid === true || img.bucket_id === 'paid-publication-media' || !img.public_url;

function Img({ img }) {
  if (paid(img)) return <div class="gallery-locked"><Icon name="lock" size={28} color="#9e9e9e" /><span>{t('webPaidContentNotice')}</span></div>;
  return <img class="gallery-img" src={currentUrl(img.public_url)} alt="" loading="lazy" draggable={false} />;
}

export default function GalleryReader({ id }) {
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [index, setIndex] = useState(0);
  const [introOpen, setIntroOpen] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const firstImage = useRef(null);
  const paging = useRef({ offset: 0, more: true, busy: false });
  const touch = useRef(null);

  const load = async () => {
    setFailed(false);
    try {
      const [{ data, error }, contributes] = await Promise.all([
        sb.rpc('get_gallery_reader_start', { target_publication_id: id, target_limit: PAGE }),
        session() ? canContribute(id) : Promise.resolve(false),
      ]);
      if (error || !data?.publication) throw error || new Error('missing');
      const images = data.images || [];
      paging.current = { offset: images.length, more: images.length >= PAGE, busy: false };
      setState({ pub: data.publication, author: data.author || {}, images, contributes, bookmarked: data.is_bookmarked === true, admin: data.is_publication_admin === true });
    } catch (_) { setFailed(true); }
  };
  useEffect(() => { load(); }, [id]);
  const more = async () => {
    const p = paging.current;
    if (p.busy || !p.more) return;
    p.busy = true;
    const { data, error } = await sb.rpc('get_gallery_reader_catalog', { target_publication_id: id, target_offset: p.offset, target_limit: PAGE });
    if (error) { p.busy = false; setMoreFailed(true); return; }
    setMoreFailed(false);
    const rows = data || [];
    paging.current = { offset: p.offset + rows.length, more: rows.length >= PAGE, busy: false };
    setState(s => ({ ...s, images: [...s.images, ...rows] }));
  };
  const vertical = state?.pub.gallery_page_direction === 'vertical';
  const go = step => setIndex(i => {
    if (i + step < 0) { setReading(false); return 0; }
    const n = Math.max(0, Math.min((state?.images.length || 1) - 1, i + step));
    if (n >= (state?.images.length || 0) - 3) more();
    return n;
  });
  useEffect(() => {
    if (!reading || vertical) return;
    const key = e => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'Escape') setReading(false); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [reading, vertical, state?.images.length]);

  if (failed) return <div class="empty">{t('galleryReadError')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>;
  if (!state) return <div class="page-loading"><span class="spinner" /></div>;
  const { pub, author, images } = state;
  const uid = session()?.user?.id;
  const canManage = (uid && uid === pub.author_id) || state.admin;
  const cover = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;
  const hint = `${t('startReading')} · ${t(vertical ? 'galleryVerticalHint' : 'galleryHorizontalHint')}${paging.current.more ? '' : ` · ${t('galleryImageCount', { count: images.length })}`}`;

  // The app's Overview: every loaded image in a 3-column grid; a tap opens it.
  const overview = () => sheet(done => (
    <Sheet onClose={() => done()}>
      <div class="gallery-overview">
        {images.map((img, i) => (
          <button key={img.id} class="gallery-overview-tile" onClick={() => { done(); openAt(i); }}>
            {paid(img) ? <Icon name="lock" size={20} color="#9e9e9e" /> : <img src={currentUrl(img.public_url)} alt="" loading="lazy" />}
          </button>
        ))}
      </div>
    </Sheet>
  ));
  const openAt = i => {
    if (vertical) { document.querySelectorAll('.gallery-vertical .gallery-img, .gallery-vertical .gallery-locked')[i]?.scrollIntoView({ block: 'start' }); return; }
    setIndex(i); setReading(true);
  };
  const addImages = async urls => {
    setPicking(false);
    if (!urls.length) return;
    const { data: rows, error } = await sb.from('user_media').update({ publication_id: id }).eq('owner_id', uid).in('public_url', [...new Set(urls)]).select('id');
    if (error || !rows?.length) { toast(t('selectedImagesUnavailable')); return; }
    load();
  };
  const bar = (
    <PubBar pub={pub} bookmarked={state.bookmarked} canManage={canManage} canSubmit={state.contributes} onCreate={() => setPicking(true)}
      upperFirst={[moreFailed && { label: t('retryAction'), onClick: more }]}
      before={[{ label: t('galleryOverview'), onClick: overview }]} />
  );
  const coverPage = (
    <div class="pub-cover-page">
      <span class="pub-cover-big">{cover ? <img src={cover} alt="" /> : <Icon name="image" size={48} color="#bdbdbd" />}</span>
      <h1 class="gallery-title">{pub.title || t('publication')}</h1>
      <a class="pub-author" href={`#/user/${pub.author_id}`}><Avatar url={author.avatar_url} size={32} /><span>{author.nickname || t('user')}</span></a>
      <button class="pub-start" disabled={!images.length} onClick={() => openAt(0)}>{hint}</button>
      {pub.content && <p class={`pub-intro${introOpen ? ' open' : ''}`} style={{ WebkitLineClamp: introOpen ? 'unset' : 4 }} onClick={() => setIntroOpen(o => !o)}>{pub.content}</p>}
    </div>
  );
  const picker = picking && <CloudPicker max={9} onClose={() => setPicking(false)} onPick={addImages} />;

  // Vertical: the cover page, then the images one under another.
  if (vertical) {
    return (
      <div class="pub-page gallery-vertical" onScroll={e => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight > el.scrollHeight - 800) more(); }}>
        {coverPage}
        <div ref={firstImage}>{images.map(img => <Img key={img.id} img={img} />)}</div>
        {bar}
        {picker}
      </div>
    );
  }
  if (reading) {
    const img = images[index];
    return (
      <div class="gallery-pager"
        onTouchStart={e => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={e => { const s = touch.current; touch.current = null; if (s == null) return; const dx = e.changedTouches[0].clientX - s; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }}>
        <div class="gallery-stage" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); go(e.clientX - r.left > r.width / 2 ? 1 : -1); }}>
          {img && <Img img={img} />}
        </div>
        <span class="gallery-count">{index + 1} / {images.length}{paging.current.more ? '+' : ''}</span>
        {bar}
        {picker}
      </div>
    );
  }

  return (
    <div class="pub-page">
      {coverPage}
      {bar}
      {picker}
    </div>
  );
}
