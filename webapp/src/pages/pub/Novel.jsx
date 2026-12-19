import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { currentUrl } from '../../media.js';
import { credits, toast } from '../../ui.js';
import { hashQuery } from '../../router.js';
import { Avatar } from '../../components/Avatar.jsx';
import { Icon } from '../../icons.jsx';
import { PubBar } from '../../components/PubBar.jsx';
import { canContribute } from '../../publication.js';
import { needsTranslation, translate } from '../../translate.js';

// novel_reader_page.dart + novel_table_of_contents_page.dart. The cover page
// (cover, title, author, Start reading, introduction); the table of contents
// (volumes, folders, chapters); chapters read a page at a time, turned with
// a click on either half, a swipe or the arrow keys. Paid chapters reach a
// browser without their text, so they show the locked notice.
const base = id => `#/publication/${encodeURIComponent(id)}`;
const chapterHref = (id, chapterId, at) => `${base(id)}/chapter/${chapterId}?type=novel${at ? `&at=${at}` : ''}`;

export default function NovelReader({ id, view, chapter }) {
  if (view === 'toc') return <Contents id={id} />;
  if (chapter) return <Chapter key={chapter} id={id} chapterId={chapter} />;
  return <Cover id={id} />;
}

function Cover({ id }) {
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const load = async () => {
    setFailed(false);
    try {
      const [{ data, error }, contributes, toc] = await Promise.all([
        sb.rpc('get_novel_reader_start', { target_publication_id: id, target_radius: 0 }),
        session() ? canContribute(id) : Promise.resolve(false),
        sb.rpc('get_novel_publication_table_of_contents', { target_publication_id: id }),
      ]);
      if (error || !data?.publication) throw error || new Error('missing');
      setState({ ...data, contributes, chapters: toc.data?.chapters || [] });
    } catch (_) { setFailed(true); }
  };
  useEffect(() => { load(); }, [id]);
  if (failed) return <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>;
  if (!state) return <div class="page-loading"><span class="spinner" /></div>;
  const pub = state.publication, author = state.author || {};
  const uid = session()?.user?.id;
  const canManage = (uid && uid === pub.author_id) || state.is_publication_admin === true;
  const cover = pub.cover_image_url && !pub.cover_image_deleted ? currentUrl(pub.cover_image_url) : null;
  const total = state.chapters.length;
  const saved = state.reading_progress?.chapter_id && state.chapters.find(c => c.id === state.reading_progress.chapter_id);
  const first = saved || state.chapters[0];
  return (
    <div class="pub-page">
      <div class="pub-cover-page">
        <span class="pub-cover-big">{cover ? <img src={cover} alt="" /> : <Icon name="book" size={48} color="#bdbdbd" />}</span>
        <h1 class="novel-title">{pub.title || t('publication')}</h1>
        <a class="pub-author" href={`#/user/${pub.author_id}`}><Avatar url={author.avatar_url} size={32} /><span>{author.nickname || t('user')}</span></a>
        <button class="pub-start" disabled={!first} onClick={() => { location.hash = chapterHref(id, first.id, saved ? 'saved' : '').slice(1); }}>
          {t('readerIntroNote', { start: t('startReading'), count: total })}
        </button>
        {pub.content && <p class="pub-intro" style={{ WebkitLineClamp: introOpen ? 'unset' : 4 }} onClick={() => setIntroOpen(o => !o)}>{pub.content}</p>}
      </div>
      <PubBar pub={pub} bookmarked={state.is_bookmarked} canManage={canManage} canSubmit={state.contributes} onCreate={newChapter}
        before={[{ label: t('tableOfContents'), href: `${base(id)}/toc?type=novel` }]} />
    </div>
  );
}

// The reader's Create: a new chapter at the end, opened in the editor.
async function newChapter() {
  const id = location.hash.split('/')[2];
  const chapterId = crypto.randomUUID();
  const { error } = await sb.rpc('create_novel_editor_chapter', { target_publication_id: id, new_chapter_id: chapterId, target_group_id: null, chapter_title: '' });
  if (error) { toast(error.message || t('opFailed')); return; }
  location.hash = `/publication/${id}/chapter/${chapterId}/edit`;
}

function Contents({ id }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null);
  const load = () => {
    setFailed(false);
    sb.rpc('get_novel_publication_table_of_contents', { target_publication_id: id }).then(({ data: d, error }) => (error ? setFailed(true) : setData(d || {})));
  };
  useEffect(load, [id]);
  if (failed) return <div class="empty">{t('tableOfContentsLoadFailed')}<div class="retry"><button class="capsule" onClick={load}>{t('retryAction')}</button></div></div>;
  if (!data) return <div class="page-loading"><span class="spinner" /></div>;
  const chapters = data.chapters || [];
  const groups = new Map((data.groups || []).filter(g => g.group_code).map(g => [String(g.group_code), g]));
  const codeById = new Map([...groups.values()].map(g => [String(g.id), String(g.group_code)]));
  const parentCode = code => { const p = groups.get(code)?.parent_id; return p == null ? null : codeById.get(String(p)) ?? null; };
  const codeUnder = (code, level) => { let cur = code; for (let d = 0; cur != null && d < 64; d++) { const p = parentCode(cur); if (p === level) return cur; cur = p; } return null; };
  const countIn = code => chapters.filter(c => { const own = c.group_code && String(c.group_code); return own && groups.has(own) && (own === code || codeUnder(own, code) != null); }).length;
  const price = c => (c.is_paid && Number(c.price) > 0 ? credits(c.price) : '');
  const chapterRow = c => (
    <a key={c.id} class="toc-chapter" href={chapterHref(id, c.id)}>
      <span class="toc-chapter-title">{c.title || t('chapterTitle', { n: c.chapter_num })}</span>
      {c.is_paid && <Icon name="lock" size={14} color="#9e9e9e" />}
      {price(c) && <span class="toc-price">{price(c)}</span>}
    </a>
  );
  const groupRow = code => {
    const g = groups.get(code);
    return (
      <button key={code} class="folder-bar toc-group" onClick={() => setOpen(code)}>
        <Icon name="folder" size={22} color="#000" />
        <span class="folder-name">{g.name || code}</span>
        <span class="folder-info">{t('groupChapterCount', { count: countIn(code) })}</span>
        <span aria-hidden="true" class="toc-arrow">→</span>
      </button>
    );
  };
  const content = [];
  if (open) {
    for (const code of groups.keys()) if (parentCode(code) === open && countIn(code) > 0) content.push(groupRow(code));
    for (const c of chapters) if (String(c.group_code || '') === open) content.push(chapterRow(c));
  } else {
    const emitted = new Set();
    let lastVolume = null;
    for (const c of chapters) {
      const own = String(c.group_code || '');
      const code = groups.has(own) ? codeUnder(own, null) ?? own : own;
      const inGroup = groups.has(code);
      if (inGroup && emitted.has(code)) continue;
      const volume = Math.max(1, parseInt(c.volume_num, 10) || 1);
      if (volume !== lastVolume) { content.push(<div key={`v${volume}`} class="toc-volume">{t('novelVolumeLabel', { number: String(volume) })}</div>); lastVolume = volume; }
      if (inGroup) { emitted.add(code); content.push(groupRow(code)); } else content.push(chapterRow(c));
    }
    for (const code of groups.keys()) if (parentCode(code) == null && countIn(code) > 0 && !emitted.has(code)) { emitted.add(code); content.push(groupRow(code)); }
  }
  const og = open && groups.get(open);
  return (
    <div class="toc-page">
      <h1 class="page-title toc-heading">{t('tableOfContents')}</h1>
      {og && (
        <button class="folder-bar open" onClick={() => setOpen(parentCode(open))}>
          <span aria-hidden="true" class="toc-back">←</span>
          <span class="folder-name">{og.name || open}</span>
          {Number(og.price) > 0 && <span class="folder-price">{credits(og.price)}</span>}
          <span class="folder-info">{t('groupChapterCount', { count: countIn(open) })}</span>
        </button>
      )}
      {!content.length && !open ? <p class="empty">{t('novelNoChapters')}</p> : <div class={open ? '' : 'toc-list'}>{content}</div>}
    </div>
  );
}

function Chapter({ id, chapterId }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [size, setSize] = useState(null);
  const box = useRef(null), flow = useRef(null), touch = useRef(null);
  const at = hashQuery().get('at');
  const [reader, setReader] = useState(null); // publication, bookmark and rights, for the bar
  const [translated, setTranslated] = useState(false);
  const [translation, setTranslation] = useState(null);
  const [translating, setTranslating] = useState(false);
  useEffect(() => {
    Promise.all([
      sb.rpc('get_novel_reader_start', { target_publication_id: id, target_radius: 0 }),
      session() ? canContribute(id) : Promise.resolve(false),
    ]).then(([{ data }, contributes]) => { if (data?.publication) setReader({ ...data, contributes }); }).catch(() => {});
  }, [id]);

  useEffect(() => {
    Promise.all([
      sb.rpc('get_novel_reader_chapter_window', { target_publication_id: id, target_chapter_id: chapterId, target_before: 1, target_after: 1 }),
      at === 'saved' && session() ? sb.from('novel_reading_progress').select('anchor_text').eq('publication_id', id).eq('user_id', session().user.id).maybeSingle() : Promise.resolve({ data: null }),
    ]).then(([{ data, error }, progress]) => {
      if (error || !data?.length) { setFailed(true); return; }
      setRows({ list: data, anchor: progress.data?.anchor_text || '' });
    });
  }, [id, chapterId]);

  const i = rows ? rows.list.findIndex(r => r.id === chapterId) : -1;
  const ch = i >= 0 ? rows.list[i] : null;
  const prev = i > 0 ? rows.list[i - 1] : null, next = rows && i >= 0 && i < rows.list.length - 1 ? rows.list[i + 1] : null;
  const locked = ch && (ch.is_locked === true || ch.content == null);
  // Plain text, as the app's reader (Text(page.body)).
  const plain = useMemo(() => (ch && !locked ? String(ch.content || '').replace(/<!--[^>]*-->/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim() : ''), [ch?.id, locked]);
  // Show translation / Show original: only when the chapter is in another language.
  const foreign = useMemo(() => !!plain && needsTranslation(plain), [plain]);
  const html = translated && translation !== null ? translation : plain;
  const toggleLanguage = async () => {
    if (translated) { setTranslated(false); return; }
    if (translation === null) {
      if (translating) return;
      setTranslating(true);
      try { setTranslation(await translate(plain)); } catch (_) { toast(t('opFailed')); setTranslating(false); return; }
      setTranslating(false);
    }
    setTranslated(true);
  };

  useEffect(() => {
    const measure = () => { const el = box.current; if (el) setSize({ w: el.clientWidth, h: el.clientHeight }); };
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, [!!ch]);
  useLayoutEffect(() => {
    const el = flow.current;
    if (!el || !size) return;
    const n = Math.max(1, Math.round(el.scrollWidth / size.w));
    setPages(n);
    let start = 0;
    if (at === 'end') start = n - 1;
    else if (at === 'saved' && rows?.anchor && ch?.content) {
      const k = ch.content.indexOf(rows.anchor);
      if (k > 0) start = Math.min(n - 1, Math.floor((k / ch.content.length) * n));
    }
    setPage(p => (p === 0 ? start : Math.min(p, n - 1)));
  }, [size?.w, size?.h, html, locked]);

  // Progress: the chapter and a few words where the page starts (best effort).
  useEffect(() => {
    if (!ch || locked || !session()) return;
    const text = ch.content || '';
    const from = Math.floor((page / Math.max(1, pages)) * text.length);
    const anchor = text.slice(from, from + 40).trim();
    if (!anchor) return;
    const timer = setTimeout(() => {
      sb.from('novel_reading_progress').upsert({ user_id: session().user.id, publication_id: id, chapter_id: ch.id, anchor_text: anchor, updated_at: new Date().toISOString() }, { onConflict: 'user_id,publication_id' }).then(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [ch?.id, page, pages]);

  const turn = step => {
    const n = page + step;
    if (n < 0) { location.hash = prev ? chapterHref(id, prev.id, 'end').slice(1) : `${base(id)}?type=novel`.slice(1); return; }
    if (n >= pages) { if (next) location.hash = chapterHref(id, next.id).slice(1); return; }
    setPage(n);
  };
  useEffect(() => {
    const key = e => { if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1); else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (failed) return <p class="empty">{t('loadFailed')}</p>;
  if (!rows) return <div class="page-loading"><span class="spinner" /></div>;
  if (!ch) return <p class="empty">{t('loadFailed')}</p>;
  const heading = ch.title || t('chapterTitle', { n: ch.chapter_num });
  return (
    <div class="novel-reader">
      <div class="novel-box" ref={box}
        onClick={e => { const r = e.currentTarget.getBoundingClientRect(); turn(e.clientX - r.left > r.width / 2 ? 1 : -1); }}
        onTouchStart={e => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={e => { const s = touch.current; touch.current = null; if (s == null) return; const dx = e.changedTouches[0].clientX - s; if (Math.abs(dx) > 40) { e.preventDefault(); turn(dx < 0 ? 1 : -1); } }}>
        {size && (
          <div class="novel-flow" ref={flow} style={{ height: `${size.h}px`, columnWidth: `${size.w - 40}px`, transform: `translateX(${-page * size.w}px)` }}>
            <h2 class="novel-chapter-title">{heading}</h2>
            {locked
              ? <div class="locked-note novel-locked"><Icon name="lock" size={24} color="#9e9e9e" /><span>{t('webPaidContentNotice')}</span></div>
              : ch.content ? <div class="novel-text">{html}</div> : <p class="novel-text">{t('noContentPlaceholder')}</p>}
          </div>
        )}
      </div>
      <span class="novel-count">{page + 1} / {pages}</span>
      {reader && (
        <PubBar pub={reader.publication} bookmarked={reader.is_bookmarked} canSubmit={reader.contributes} onCreate={newChapter}
          canManage={(session()?.user?.id && session().user.id === reader.publication.author_id) || reader.is_publication_admin === true}
          upperExtra={[foreign && { label: t(translated ? 'showOriginal' : 'showTranslation'), disabled: translating, onClick: toggleLanguage }]}
          before={[{ label: t('tableOfContents'), href: `${base(id)}/toc?type=novel` }]} />
      )}
    </div>
  );
}
