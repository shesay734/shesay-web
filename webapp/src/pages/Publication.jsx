import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { hashQuery } from '../router.js';

// openPublicationReader (newsstand_page.dart): the reader for the
// publication's type. Links carry ?type=; without it the type is looked up.
const READERS = {
  novel: () => import('./pub/Novel.jsx'),
  report_collection: () => import('./pub/Posts.jsx'),
  forum: () => import('./pub/Posts.jsx'),
  gallery: () => import('./pub/Gallery.jsx'),
};

export default function Publication({ id, view, chapter }) {
  const [type, setType] = useState(hashQuery().get('type'));
  const [Reader, setReader] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (type) return;
    sb.rpc('get_publication_reader_bundle', { target_publication_id: id }).then(({ data, error }) => {
      const kind = data?.publication?.publication_type;
      if (error || !kind) setFailed(true); else setType(kind);
    });
  }, [id]);
  useEffect(() => {
    if (!type) return;
    const load = READERS[type];
    if (!load) { setFailed(true); return; }
    load().then(m => setReader(() => m.default)).catch(() => setFailed(true));
  }, [type]);
  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!Reader) return <div class="page-loading"><span class="spinner" /></div>;
  return <Reader id={id} type={type} view={view} chapter={chapter} />;
}
