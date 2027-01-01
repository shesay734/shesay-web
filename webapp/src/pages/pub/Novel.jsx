import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { currentUrl } from '../../media.js';
import { credits, toast } from '../../ui.js';
import { hashQuery } from '../../router.js';
import { Avatar } from '../../components/Avatar.jsx';
import { Icon } from '../../icons.jsx';
import { PriceTag } from '../../components/PostCard.jsx';
import { PubBar } from '../../components/PubBar.jsx';
import { CommentArea, useComments } from '../../components/Comments.jsx';
import { canContribute } from '../../publication.js';
import { needsTranslation, translate } from '../../translate.js';

// novel_reader_page.dart + novel_table_of_contents_page.dart. The cover page
// (cover, title, author, Start reading, introduction); the table of contents
// (volumes, folders, chapters); chapters read a page at a time, turned with
// a click on either half, a swipe or the arrow keys. Paid chapters reach a
// browser without their text, so they show the locked notice. A long press
// (or right click) on a paragraph comments on it; paragraphs with comments
// carry their number.
// l10n: commentOnParagraph paragraphComments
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
        <span class="folder-name">{g.name || code}</span>
        <span class="folder-info">{t('groupChapterCount', { count: countIn(code) })}</span>
        <Icon name="arrowForward" size={24} color="#000" />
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
          <Icon name="arrowBack" size={24} color="#000" />
          <span class="folder-name">{og.name || open}</span>
          <PriceTag price={og.price} white />
          <span class="folder-info">{t('groupChapterCount', { count: countIn(open) })}</span>
        </button>
      )}
      {!content.length && !open ? <p class="empty">{t('novelNoChapters')}</p> : <div class={open ? '' : 'toc-list'}>{content}</div>}
    </div>
  );
}

// The chapter's lines as shown (plain text, as the app's reader), with the
// number of the paragraph: a paragraph is a line that is not blank.
function chapterLines(content) {
  const lines = [];
  let n = -1;
  for (const line of String(content || '').split('\n')) {
    if (line.trim()) n++;
    const text = line.replace(/<!--[^>]*-->/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trimEnd();
    if (text.trim()) lines.push({ text, paragraph: n });
    else if (!line.trim() && lines.length && lines[lines.length - 1].text) lines.push({ text: '' });
  }
  while (lines.length && !lines[lines.length - 1].text) lines.pop();
  return lines;
}

// How many comments this reader sees under each paragraph, replies included.
async function paragraphCounts(chapterId) {
  const uid = session()?.user?.id, counts = {}, size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from('comments').select('paragraph,user_id,review_failed').eq('chapter_id', chapterId).not('paragraph', 'is', null).order('id').range(from, from + size - 1);
    if (error) throw error;
    for (const c of data) if (c.review_failed !== true || c.user_id === uid) counts[c.paragraph] = (counts[c.paragraph] || 0) + 1;
    if (data.length < size) return counts;
  }
}

function ParagraphComments({ chapterId, paragraph, onClose }) {
  const area = useComments({ chapter_id: chapterId, paragraph });
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="paragraph-comments" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        {area.ready ? <CommentArea area={area} title={t('paragraphComments')} /> : <div class="page-loading"><span class="spinner" /></div>}
      </div>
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
  const at = hashQuery().get('at'), wanted = hashQuery().get('paragraph');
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
  const lines = useMemo(() => (ch && !locked ? chapterLines(ch.content) : []), [ch?.id, locked]);
  const plain = useMemo(() => lines.map(l => l.text).join('\n'), [lines]);
  // Show translation / Show original: only when the chapter is in another language.
  const foreign = useMemo(() => !!plain && needsTranslation(plain), [plain]);
  // A translation keeps the lines, so the paragraphs stay where they are.
  const shown = useMemo(() => {
    if (!translated || translation === null) return lines;
    const own = lines.filter(l => l.text);
    let n = 0;
    return translation.split('\n').map(text => (text.trim() ? { text: text.trimEnd(), paragraph: own[n++]?.paragraph } : { text: '' }));
  }, [lines, translated, translation]);
  const [counts, setCounts] = useState({});
  const [commenting, setCommenting] = useState(null); // the paragraph whose comments are open
  const [menu, setMenu] = useState(null); // { paragraph, x, y }
  const press = useRef(null), held = useRef(false);
  const count = () => paragraphCounts(chapterId).then(setCounts).catch(() => {});
  useEffect(() => { if (ch && !locked) count(); }, [ch?.id, locked]);
  useEffect(() => { setMenu(null); }, [page]);
  const askParagraph = (target, x, y) => {
    const line = target.closest?.('[data-paragraph]');
    if (line) setMenu({ paragraph: Number(line.dataset.paragraph), x, y });
    return !!line;
  };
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
    const line = wanted !== null && el.querySelector(`[data-paragraph="${wanted}"]`);
    if (line) start = Math.min(n - 1, Math.floor(line.offsetLeft / size.w));
    else if (at === 'end') start = n - 1;
    else if (at === 'saved' && rows?.anchor && ch?.content) {
      const k = ch.content.indexOf(rows.anchor);
      if (k > 0) start = Math.min(n - 1, Math.floor((k / ch.content.length) * n));
    }
    setPage(p => (p === 0 ? start : Math.min(p, n - 1)));
  }, [size?.w, size?.h, shown, locked]);
  // A comment notice opens the paragraph's comments.
  useEffect(() => { if (wanted !== null && lines.some(l => l.paragraph === Number(wanted))) setCommenting(Number(wanted)); }, [lines]);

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

  const closeComments = () => { setCommenting(null); count(); };
  const turn = step => {
    const n = page + step;
    if (n < 0) { location.hash = prev ? chapterHref(id, prev.id, 'end').slice(1) : `${base(id)}?type=novel`.slice(1); return; }
    if (n >= pages) { if (next) location.hash = chapterHref(id, next.id).slice(1); return; }
    setPage(n);
  };
  useEffect(() => {
    const key = e => { if (commenting !== null) { if (e.key === 'Escape') closeComments(); } else if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1); else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1); };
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
        onContextMenu={e => { if (askParagraph(e.target, e.clientX, e.clientY)) e.preventDefault(); }}
        onClick={e => { if (held.current) { held.current = false; return; } const r = e.currentTarget.getBoundingClientRect(); turn(e.clientX - r.left > r.width / 2 ? 1 : -1); }}
        onTouchStart={e => {
          const p = e.touches[0], target = e.target;
          touch.current = p.clientX; held.current = false;
          clearTimeout(press.current);
          press.current = setTimeout(() => { held.current = askParagraph(target, p.clientX, p.clientY); }, 500);
        }}
        onTouchMove={e => { if (Math.abs(e.touches[0].clientX - touch.current) > 10) clearTimeout(press.current); }}
        onTouchEnd={e => { clearTimeout(press.current); const s = touch.current; touch.current = null; if (s == null) return; const dx = e.changedTouches[0].clientX - s; if (Math.abs(dx) > 40) { e.preventDefault(); turn(dx < 0 ? 1 : -1); } }}>
        {size && (
          <div class="novel-flow" ref={flow} style={{ height: `${size.h}px`, columnWidth: `${size.w - 40}px`, transform: `translateX(${-page * size.w}px)` }}>
            <h2 class="novel-chapter-title">{heading}</h2>
            {locked
              ? <div class="locked-note novel-locked"><Icon name="lock" size={24} color="#9e9e9e" /><span>{t('webPaidContentNotice')}</span></div>
              : ch.content ? <div class="novel-text">{shown.map((l, k) => (
                <Fragment key={k}>
                  {k > 0 && '\n'}
                  {l.paragraph === undefined ? l.text : <span data-paragraph={l.paragraph}>{l.text}</span>}
                  {counts[l.paragraph] > 0 && (
                    <span class="paragraph-mark"><button aria-label={`${t('paragraphComments')} ${counts[l.paragraph]}`} onClick={e => { e.stopPropagation(); setCommenting(l.paragraph); }}>
                      <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M7 1.1H11A6.2 6.2 0 0 1 17.2 7.3V8.3A6.2 6.2 0 0 1 11 14.5H7.4Q5.4 16.4 2.9 16.4Q3.8 15 3.5 13.4A6.2 6.2 0 0 1 .8 8.3V7.3A6.2 6.2 0 0 1 7 1.1Z" /></svg><span>{counts[l.paragraph] > 99 ? '99+' : counts[l.paragraph]}</span>
                    </button></span>
                  )}
                </Fragment>
              ))}</div> : <p class="novel-text">{t('noContentPlaceholder')}</p>}
          </div>
        )}
      </div>
      {menu && (
        <div class="point-menu" onClick={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null); }}>
          <div class="popup" style={{ left: `${Math.min(menu.x, innerWidth - 230)}px`, top: `${Math.max(8, menu.y - 60)}px` }}>
            <button onClick={() => setCommenting(menu.paragraph)}>{t('commentOnParagraph')}</button>
          </div>
        </div>
      )}
      {commenting !== null && <ParagraphComments chapterId={chapterId} paragraph={commenting} onClose={closeComments} />}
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
