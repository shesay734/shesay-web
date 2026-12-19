import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { relativeTime, previewText } from '../format.js';
import { currentUrl } from '../media.js';
import { Icon } from '../icons.jsx';

// newsstand_page.dart: Latest (newest posts and chapters inside listed
// publications), then one row of covers per publication type.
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

function Cover({ pub }) {
  const url = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;
  return (
    <a class="cover" href={openPub(pub)}>
      <span class="cover-img">{url ? <img src={url} alt="" loading="lazy" /> : <span class="cover-empty">{pub.title}</span>}</span>
      <span class="cover-title">{pub.title}</span>
      <span class="cover-tag"><Icon name={TYPE_ICON[pub.publication_type] || 'books'} size={16} color="#000" /><span>{pub.author_name}</span></span>
    </a>
  );
}

export default function Shelf() {
  const [pubs, setPubs] = useState(null);
  const [latest, setLatest] = useState([]);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    (async () => {
      const { data, error } = await sb.rpc('get_newsstand_bundle', { target_latest_count: 0 });
      if (error) { setFailed(true); return; }
      const list = (data?.publications || []).map(p => ({ ...p, author_name: p.author_name || '' }));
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
  return (
    <div class="shelf">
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
        if (!items.length) return null;
        return (
          <section class="shelf-section" key={type}>
            <h3 class="section-title">{t(label)}</h3>
            <div class="cover-row">{items.map(p => <Cover key={p.id} pub={p} />)}</div>
          </section>
        );
      })}
    </div>
  );
}
