import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { relativeTime, previewText } from '../format.js';
import { currentUrl } from '../media.js';
import { Icon } from '../icons.jsx';
import { loadHomeSections, sectionsAbove } from '../homeSections.js';

// newsstand_page.dart: Recommended, Latest (newest posts and chapters inside
// listed publications), then one row of covers per publication type, whose
// arrow lists every publication of that type; custom sections from SheAdmin
// sit above the built-in section they name.
// l10n: novel reportCollection imageCollection forum
const TYPES = [['novel', 'novel'], ['report_collection', 'reportCollection'], ['gallery', 'imageCollection'], ['forum', 'forum']];
const TYPE_ICON = { novel: 'book', forum: 'forum', gallery: 'image', report_collection: 'books' };
const openPub = pub => `#/publication/${encodeURIComponent(pub.id)}?type=${pub.publication_type || ''}`;
// A latest entry opens its chapter (novels) or its post.
const openLatest = (row, pub) => (row.content_type === 'novel' ? `#/publication/${encodeURIComponent(pub.id)}/chapter/${row.content_id}?type=novel` : `#/post/${row.content_id}`);

function latestText(row) {
  if (row.content_type === 'image') return t('updatedImageCount', { count: Number(row.image_count) || 1 });
  const d = row.content_detail || {};
  const title = String(d.title || '').trim();
  if (title) return title;
  if (Number(row.price) > 0) return t('noTitle');
  const raw = String(d.content || '');
  const text = previewText(raw).replace(/\s+/g, ' ').trim();
  if (!text && raw.trim()) return `[${t('image')}]`;
  return text;
}

export function Cover({ pub }) {
  const url = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;
  return (
    <a class="cover" href={openPub(pub)}>
      <span class="cover-img">{url ? <img src={url} alt="" loading="lazy" /> : <span class="cover-empty">{pub.title}</span>}</span>
      <span class="cover-title">{pub.title}</span>
      <span class="cover-tag"><Icon name={TYPE_ICON[pub.publication_type] || 'books'} size={16} color="#000" /><span>{pub.author_name}</span></span>
    </a>
  );
}

const bg = url => (url ? { backgroundImage: `url("${currentUrl(url).replace(/"/g, '%22')}")` } : null);
const coverUrl = pub => (pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null);

// A custom section in its SheAdmin style: carousel, grid (6 covers),
// large_card (background, cover, title, subtitle) or showcase (one card
// with its own title and four covers).
function CustomSection({ section, byId }) {
  const entries = section.items.map(item => [item, byId.get(item.targetId)]).filter(([, pub]) => pub);
  if (!entries.length) return null;
  const pubs = entries.map(([, pub]) => pub);
  let body;
  if (section.style === 'grid') body = <div class="cover-grid">{pubs.slice(0, 6).map(p => <Cover key={p.id} pub={p} />)}</div>;
  else if (section.style === 'large_card') {
    body = (
      <div class="large-cards">{entries.map(([item, pub]) => (
        <a key={pub.id} class="large-card" href={openPub(pub)} style={bg(item.backgroundUrl || pub.background_image_url)}>
          <span class="large-card-cover">{coverUrl(pub) && <img src={coverUrl(pub)} alt="" loading="lazy" />}</span>
          <span class="large-card-text"><strong>{pub.title}</strong>{(item.subtitle || pub.summary) && <span>{item.subtitle || pub.summary}</span>}</span>
        </a>
      ))}</div>
    );
  } else if (section.style === 'showcase') {
    body = (
      <div class="showcase">
        <div class="showcase-card" style={bg(section.backgroundUrl)}>{section.cardTitle && <strong>{section.cardTitle}</strong>}</div>
        <div class="showcase-covers">{pubs.slice(0, 4).map(p => <a key={p.id} href={openPub(p)} class="cover-img">{coverUrl(p) ? <img src={coverUrl(p)} alt="" loading="lazy" /> : <span class="cover-empty">{p.title}</span>}</a>)}</div>
      </div>
    );
  } else body = <div class="cover-row">{pubs.slice(0, 6).map(p => <Cover key={p.id} pub={p} />)}</div>;
  return <section class="shelf-section">{section.title.trim() && <h3 class="section-title">{section.title}</h3>}{body}</section>;
}

export default function Shelf() {
  const [pubs, setPubs] = useState(null);
  const [latest, setLatest] = useState([]);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [sections, setSections] = useState([]);
  const [recommendOrder, setRecommendOrder] = useState(new Map());
  useEffect(() => {
    loadHomeSections('bookshelf').then(setSections);
    (async () => {
      const { data, error } = await sb.rpc('get_newsstand_bundle', { target_latest_count: 0 });
      if (error) { setFailed(true); return; }
      const list = (data?.publications || []).map(p => ({ ...p, author_name: p.author_name || '' }));
      setRecommendOrder(new Map((data?.recommendations || []).map((r, i) => [String(r.target_id), i])));
      setPubs(list);
      const byId = new Map(list.map(p => [String(p.id), p]));
      const { data: rows } = await sb.from('reader_content_index')
        .select('price,content_detail,created_at,parent_content_id,content_type,content_id')
        .eq('parent_content_type', 'publication').in('content_type', ['post', 'novel']).eq('status', 'listed')
        .order('created_at', { ascending: false }).limit(80);
      const entries = [];
      for (const row of rows || []) {
        const pub = byId.get(String(row.parent_content_id));
        if (!pub) continue;
        const text = latestText(row);
        if (!text) continue;
        entries.push({ row, pub, text });
        if (entries.length >= 15) break;
      }
      setLatest(entries);
    })();
  }, []);
  if (failed) return <p class="empty">{t('dataLoadFailed')}</p>;
  if (!pubs) return <div class="page-loading"><span class="spinner" /></div>;
  const pages = Math.ceil(latest.length / 3);
  const byId = new Map(pubs.map(p => [String(p.id), p]));
  const custom = anchor => sectionsAbove(sections, anchor).map(sec => <CustomSection key={sec.id} section={sec} byId={byId} />);
  // Item 125: Recommended leaves out what the sections below already show.
  const below = new Set([
    ...TYPES.flatMap(([type]) => pubs.filter(p => p.publication_type === type).slice(0, 6).map(p => String(p.id))),
    ...sections.flatMap(sec => sec.items.map(i => i.targetId)),
  ]);
  const recommended = pubs.filter(p => recommendOrder.has(String(p.id)) && !below.has(String(p.id)))
    .sort((a, b) => recommendOrder.get(String(a.id)) - recommendOrder.get(String(b.id)));
  return (
    <div class="shelf">
      {custom('recommended')}
      {recommended.length > 0 && (
        <section class="shelf-section">
          <h3 class="section-title">{t('recommend')}</h3>
          <div class="cover-row">{recommended.slice(0, 6).map(p => <Cover key={p.id} pub={p} />)}</div>
        </section>
      )}
      {custom('latest')}
      {latest.length > 0 && (
        <section class="latest">
          <h3 class="section-title">{t('latest')}</h3>
          <div class="latest-rows">
            {latest.slice(page * 3, page * 3 + 3).map(({ row, pub, text }) => (
              <a class="latest-row" key={row.content_id} href={openLatest(row, pub)}>
                <span class="latest-text">{text}</span>
                <span class="latest-meta"><Icon name="lensBlur" size={14} color="rgba(0,0,0,.54)" /><span class="latest-pub">{pub.title}</span><span>{relativeTime(row.created_at)}</span></span>
              </a>
            ))}
          </div>
          {pages > 1 && <div class="latest-pager">{Array.from({ length: pages }, (_, i) => <button key={i} class={i === page ? 'on' : ''} onClick={() => setPage(i)} aria-label={`${i + 1}`} />)}</div>}
        </section>
      )}
      {TYPES.map(([type, label]) => {
        const items = pubs.filter(p => p.publication_type === type).slice(0, 6);
        return (
          <div key={type}>
            {custom(type)}
            {items.length > 0 && (
              <section class="shelf-section">
                <a class="section-title section-more" href={`#/shelf/${type}`}>{t(label)}<span class="more-arrow"><Icon name="chevronRight" size={18} color="#757575" /></span></a>
                <div class="cover-row">{items.map(p => <Cover key={p.id} pub={p} />)}</div>
              </section>
            )}
          </div>
        );
      })}
      {custom('end')}
    </div>
  );
}

// PublicationCategoryPage: every listed publication of one type, as a grid.
const ALL_NAMES = { novel: 'allNovelPublications', report_collection: 'allReportPublications', gallery: 'allGalleryPublications', forum: 'allForumPublications' };
// l10n: allNovelPublications allReportPublications allGalleryPublications allForumPublications allPublications
export function ShelfCategory({ type }) {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false); setItems(null);
    sb.rpc('get_newsstand_bundle', { target_latest_count: 0 }).then(({ data, error }) => {
      if (error) { setFailed(true); return; }
      setItems((data?.publications || []).filter(p => p.publication_type === type).map(p => ({ ...p, author_name: p.author_name || '' })));
    });
  };
  useEffect(load, [type]);
  return (
    <div>
      <h1 class="page-title">{t(ALL_NAMES[type] || 'allPublications')}</h1>
      {failed && <div class="empty">{t('dataLoadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>}
      {!failed && !items && <div class="page-loading"><span class="spinner" /></div>}
      {items && !items.length && <p class="empty">{t('noPublication')}</p>}
      {items && items.length > 0 && <div class="cover-grid page">{items.map(p => <Cover key={p.id} pub={p} />)}</div>}
    </div>
  );
}
