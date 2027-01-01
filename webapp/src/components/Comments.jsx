import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, session, loginUrl } from '../sb.js';
import { relativeTime } from '../format.js';
import { isVideoUrl, mediaMarkdown } from '../editorTools.js';
import { stored } from '../pendingUploads.js';
import { currentUrl, loadVerdicts, mediaView } from '../media.js';
import { Avatar } from './Avatar.jsx';
import { Icon } from '../icons.jsx';
import { useMe } from './Sidebars.jsx';
import { CloudPicker } from './CloudPicker.jsx';
import { ActionSheet } from './ActionSheet.jsx';
import { ask } from './dialogs.jsx';
import { needsTranslation, translationByDefault, translate } from '../translate.js';
import { go } from '../router.js';
import { openReport } from '../pages/Report.jsx';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';

// comment_area.dart: the comments of a post, or of a paragraph of a chapter,
// with their input bar.
const isAdminRole = role => role === 'admin' || role === 'super_admin';
const COMMENT_SELECT = '*, profiles!comments_user_id_fkey(nickname, avatar_url, id, role), reply_to_user:profiles!comments_reply_to_user_id_fkey(nickname, avatar_url, id, role)';

function heatSort(list, all) {
  const replies = id => all.filter(c => c.parent_comment_id === id).length;
  return [...list].sort((a, b) => ((b.like_count || 0) + replies(b.id)) - ((a.like_count || 0) + replies(a.id)));
}

const IMG_RE = /!\[[^\]]*\]\(([^)]+)\)/g;
const MEDIA_RE = /!\[[^\]]*\]\(([^)]+)\)|<!--video:([^>\s]+)-->/g;
const LINK_RE = /\[🔗\s?([^\]]*)\]\(([^)]+)\)/g;
const commentMediaUrls = text => [...String(text || '').matchAll(MEDIA_RE)].map(m => m[1] || m[2]);

// Avatar, grey bubble (name + text), media row,
// then time · Reply · heart; replies 40 px in, joined by the thread line.
function Comment({ c, all, depth = 0, onReply, onLike, onMenu, uid }) {
  const isReply = depth > 0;
  const name = c.profiles?.nickname || t('user');
  const raw = String(c.content || '');
  const media = [...raw.matchAll(MEDIA_RE)].map(m => ({ url: m[1] || m[2], video: !!m[2] })).filter(m => mediaView(m.url) !== 'hidden');
  const files = [...raw.matchAll(LINK_RE)].map(m => ({ name: m[1], href: m[2] }));
  const text = raw.replace(IMG_RE, '').replace(/<!--video:[^>\s]+-->/g, '').replace(LINK_RE, '').trim();
  const hasWords = /[\p{L}\p{N}]/u.test(text);
  const foreign = hasWords && needsTranslation(text);
  const [original, setOriginal] = useState(() => !translationByDefault());
  const [translated, setTranslated] = useState(null);
  useEffect(() => {
    if (!foreign || original || translated !== null) return;
    let live = true;
    translate(text).then(v => live && setTranslated(v)).catch(() => live && setOriginal(true));
    return () => { live = false; };
  }, [foreign, original]);
  const shown = original || translated === null ? text : translated;
  const replyTo = c.reply_to_user_id && c.reply_to_user?.nickname ? `@${c.reply_to_user.nickname}  ` : '';

  const children = isReply ? [] : all.filter(r => r.parent_comment_id === c.id);
  const [count, setCount] = useState(2);
  const collapsible = children.length > 2;
  const displayed = collapsible ? Math.min(count, children.length) : children.length;
  const expanded = count > 2;

  // The thread line: measured like the app (_MeasuredCommentThreadPainter).
  const root = useRef(null), avatar = useRef(null), control = useRef(null), replyRefs = useRef([]);
  const [lines, setLines] = useState('');
  useLayoutEffect(() => {
    if (isReply || !displayed) { setLines(''); return; }
    const measure = () => {
      const r = root.current?.getBoundingClientRect();
      const a = avatar.current?.getBoundingClientRect();
      if (!r || !a) return;
      const x = a.left + a.width / 2 - r.left, y0 = a.top + a.height / 2 - r.top;
      const targets = replyRefs.current.slice(0, displayed).filter(Boolean).map(el => { const b = el.getBoundingClientRect(); return [b.left - r.left + 17, b.top - r.top + 17, 18]; });
      if (control.current) { const b = control.current.getBoundingClientRect(); targets.push([b.left - r.left, b.top - r.top + 8, 3]); }
      if (!targets.length) return;
      const end = targets[targets.length - 1][1];
      let d = `M${x} ${y0 + 20}L${x} ${end - 11}`;
      for (const [tx, ty, inset] of targets) d += `M${x} ${ty - 11}Q${x} ${ty} ${x + 8} ${ty}L${tx - inset} ${ty}`;
      setLines(d);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root.current);
    return () => ro.disconnect();
  }, [displayed, collapsible, expanded]);

  // Long press (or right click) opens the comment's sheet, as in the app.
  const press = useRef(null);
  const menu = e => { e.preventDefault(); e.stopPropagation(); if (press.current) clearTimeout(press.current.timer); press.current = null; onMenu(c); };
  const hold = {
    onContextMenu: menu,
    onTouchStart: e => { e.stopPropagation(); const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; onMenu(c); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  };

  return (
    <div class={`c${isReply ? ' reply' : ''}`} ref={root}>
      {lines && <svg class="c-lines" aria-hidden="true"><path d={lines} /></svg>}
      <div class="c-row" {...hold}>
        <span ref={avatar} class="c-avatar"><Avatar url={c.profiles?.avatar_url} size={isReply ? 34 : 38} admin={isAdminRole(c.profiles?.role)} onClick={() => c.user_id && go(`/user/${c.user_id}`)} /></span>
        <div class="c-main">
          <div class="c-bubble">
            <div class="c-name">{name}</div>
            {(replyTo || shown) && <div class="c-text">{replyTo}{shown}</div>}
            {files.length > 0 && <div class="c-files">{files.map(f => <a key={f.href} class="cloud-link" href={f.href} target="_blank" rel="noopener">🔗{f.name}</a>)}</div>}
            {c.review_failed && c.user_id === uid && <span class="violation-mark inside">!</span>}
          </div>
          {media.length > 0 && (
            <div class="c-media">
              {media.map(m => m.video
                ? <video key={m.url} src={currentUrl(m.url)} controls preload="metadata" playsInline />
                : <a key={m.url} href={m.url} target="_blank" rel="noopener"><img src={currentUrl(m.url)} alt="" loading="lazy" /></a>)}
            </div>
          )}
          <div class="c-actions">
            {foreign && <button onClick={() => setOriginal(o => !o)}>{original ? t('showTranslation') : t('showOriginal')}</button>}
            <span>{relativeTime(c.created_at)}</span>
            <span class="spacer" />
            <button class="c-reply-btn" onClick={() => onReply(c)}>{t('reply')}</button>
            <button class={`c-like${c.__liked ? ' on' : ''}`} onClick={() => onLike(c)} aria-label="Like">
              <Icon name={c.__liked ? 'favorite' : 'favoriteBorder'} size={14} />{c.like_count > 0 && <span>{c.like_count}</span>}
            </button>
          </div>
        </div>
      </div>
      {displayed > 0 && (
        <div class="c-replies">
          {children.slice(0, displayed).map((r, i) => (
            <div key={r.id} ref={el => { replyRefs.current[i] = el; }}>
              <Comment c={r} all={all} depth={1} onReply={onReply} onLike={onLike} onMenu={onMenu} uid={uid} />
            </div>
          ))}
        </div>
      )}
      {collapsible && (
        <div class="c-expand" ref={control}>
          {!expanded
            ? <button onClick={() => setCount(Math.min(7, children.length))}>{t('expandReplies', { count: children.length - displayed })}</button>
            : <>
                {displayed < children.length && <button onClick={() => setCount(Math.min(displayed + 5, children.length))}>{t('expandReplies', { count: children.length - displayed })}</button>}
                <button onClick={() => setCount(2)}>{t('collapse')}</button>
              </>}
        </div>
      )}
    </div>
  );
}

const EMOJIS = ['😀', '😂', '🥹', '😍', '😢', '😡', '👍'];

// The comments of `target`: { post_id } or { chapter_id, paragraph }.
export function useComments(target) {
  const uid = session()?.user?.id || null;
  const [list, setList] = useState([]);
  const [ready, setReady] = useState(false);
  async function reload() {
    const { data } = await sb.from('comments').select(COMMENT_SELECT).match(target).order('created_at', { ascending: true });
    let rows = (data || []).filter(c => c.review_failed !== true || c.user_id === uid);
    if (uid && rows.length) {
      const { data: liked } = await sb.from('comment_likes').select('comment_id').eq('user_id', uid).in('comment_id', rows.map(c => c.id));
      const set = new Set((liked || []).map(r => r.comment_id));
      rows = rows.map(c => ({ ...c, __liked: set.has(c.id) }));
    }
    setList(rows);
    setReady(true);
    const urls = rows.flatMap(c => commentMediaUrls(c.content));
    if (urls.length) loadVerdicts(urls).then(() => setList(l => [...l]));
  }
  useEffect(() => { reload(); }, Object.values(target));
  return { target, list, setList, ready, reload };
}

// `jump`: the page opens at the comments. `children`: beside the input while
// nothing is typed.
export function CommentArea({ area, title, jump = false, children }) {
  const { target, list: comments, setList: setComments, ready, reload } = area;
  const [sort, setSort] = useState('hot');
  const [sortOpen, setSortOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [commentMenu, setCommentMenu] = useState(null);
  const [focused, setFocused] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState([]); // pictures and videos added from Cloud Service
  const attachments = useRef(new Map()); // "🔗name" label in the input → its Markdown
  const bar = useRef(null), input = useRef(null), commentsRef = useRef(null);
  const toComments = useRef(jump);
  const uid = session()?.user?.id || null;
  const me = useMe();
  const requireLogin = () => { if (!uid) { location.href = loginUrl(); return true; } return false; };

  // Arriving from "Log in to comment" on a shared post: open at the
  // comments with the comment box ready, once they are on the page (pictures
  // above may still change the height, so the position is set again a moment
  // later).
  useEffect(() => {
    if (!toComments.current || !ready) return;
    toComments.current = false;
    const place = () => commentsRef.current?.scrollIntoView({ block: 'start' });
    requestAnimationFrame(() => {
      place();
      if (uid) input.current?.focus({ preventScroll: true });
    });
    const again = setTimeout(place, 500);
    return () => clearTimeout(again);
  }, [ready]);

  // The comment's long-press sheet: Reply, Delete (own), Report.
  const deleteComment = async c => {
    if (!await ask({ title: t('deleteComment'), message: t('deleteCommentConfirm'), confirmLabel: t('delete'), danger: true })) return;
    const { error } = await sb.from('comments').delete().eq('id', c.id);
    if (error) { toast(t('deleteFailed')); return; }
    // Replies go with it (ON DELETE CASCADE).
    setComments(list => {
      const removed = new Set([c.id]);
      for (let grew = true; grew;) { grew = false; for (const x of list) if (!removed.has(x.id) && removed.has(x.parent_comment_id)) { removed.add(x.id); grew = true; } }
      if (replyTo && removed.has(replyTo.id)) setReplyTo(null);
      return list.filter(x => !removed.has(x.id));
    });
    toast(t('deleted'));
  };

  async function likeComment(c) {
    if (requireLogin()) return;
    const was = !!c.__liked;
    setComments(list => list.map(x => x.id === c.id ? { ...x, __liked: !was, like_count: Math.max(0, (x.like_count || 0) + (was ? -1 : 1)) } : x));
    const { error } = was
      ? await sb.from('comment_likes').delete().eq('user_id', uid).eq('comment_id', c.id)
      : await sb.from('comment_likes').insert({ user_id: uid, comment_id: c.id });
    if (error && error.code !== '23505') setComments(list => list.map(x => x.id === c.id ? c : x));
  }

  async function send(e) {
    e?.preventDefault();
    if (requireLogin()) return;
    let text = draft;
    attachments.current.forEach((markdown, label) => { text = text.replace(label, markdown); });
    text = text.trim();
    if (!text) return;
    const row = { ...target, user_id: uid, content: text };
    if (replyTo) {
      row.parent_comment_id = replyTo.parent_comment_id || replyTo.id;
      if (replyTo.parent_comment_id) row.reply_to_user_id = replyTo.user_id;
    }
    const before = { draft, pending, labels: new Map(attachments.current) };
    setDraft(''); setReplyTo(null); setPending([]); setEmojiOpen(false);
    attachments.current = new Map();
    input.current?.blur();
    // Shown as sent at once; it goes when its pictures are stored.
    const mine = { ...row, id: crypto.randomUUID(), created_at: new Date().toISOString(), like_count: 0, profiles: me || {}, reply_to_user: replyTo?.profiles };
    setComments(list => [...list, mine]);
    let error = null;
    try { await stored(text); ({ error } = await sb.from('comments').insert(row)); } catch (e) { error = e; }
    if (error) {
      setComments(list => list.filter(c => c !== mine));
      setDraft(before.draft); setPending(before.pending); attachments.current = before.labels;
      toast(restrictionMessage(error) || t('publishRetry'));
      return;
    }
    reload();
  }

  // Text goes in where the cursor is (emoji, "🔗image" labels).
  const insertText = value => {
    const el = input.current;
    const at = el && el.selectionStart != null ? el.selectionStart : draft.length;
    const next = draft.slice(0, at) + value + draft.slice(at);
    setDraft(next);
    requestAnimationFrame(() => { if (!el) return; el.focus(); el.setSelectionRange(at + value.length, at + value.length); });
  };
  const addPicks = picks => {
    setPicking(false);
    const labels = picks.map(({ url, video, markdown, name }) => {
      const words = `🔗${url && !video ? 'image' : name}`;
      let label = words, n = 2;
      while (attachments.current.has(label)) label = `${words} (${n++})`;
      attachments.current.set(label, markdown || mediaMarkdown(url));
      return label;
    });
    setPending(p => [...p, ...picks.filter(x => x.url && !p.includes(x.url)).map(x => x.url)]);
    insertText(labels.join(' '));
  };
  const removeImage = url => {
    setPending(p => p.filter(u => u !== url));
    const markdown = mediaMarkdown(url);
    let text = draft;
    attachments.current.forEach((value, label) => {
      if (value === markdown) { text = text.replace(label, ''); attachments.current.delete(label); }
    });
    setDraft(text);
  };
  const reply = c => { if (requireLogin()) return; setReplyTo(c); setEmojiOpen(false); setTimeout(() => input.current?.focus(), 0); };

  // A click outside the bar ends the input (_exitCommentInput).
  useEffect(() => {
    if (!emojiOpen) return;
    const off = e => { if (!bar.current?.contains(e.target)) setEmojiOpen(false); };
    addEventListener('mousedown', off);
    return () => removeEventListener('mousedown', off);
  }, [emojiOpen]);

  const newest = (a, b) => String(b.created_at).localeCompare(String(a.created_at));
  const top = comments.filter(c => !c.parent_comment_id);
  const minePart = c => c.user_id === uid || comments.some(r => r.parent_comment_id === c.id && r.user_id === uid);
  const ordered = sort === 'latest' ? [...top].sort(newest) : sort === 'mine' ? top.filter(minePart).sort(newest) : heatSort(top, comments);
  const sortLabel = { hot: t('hot'), latest: t('latest'), mine: t('onlyMine') };
  const active = focused || emojiOpen;
  const keepFocus = e => e.preventDefault();
  return (
    <>
      <section class={`comments${jump ? ' jump' : ''}`} ref={commentsRef}>
        <div class="comments-head">
          <h2>{title}</h2>
          <span class="spacer" />
          <div class="sort-menu">
            <button class="sort-btn" onClick={() => setSortOpen(o => !o)}>{sortLabel[sort]}<Icon name="keyboardArrowDown" size={18} /></button>
            {sortOpen && (
              <div class="popup">
                {['hot', 'latest', 'mine'].map(k => <button key={k} class={k === sort ? 'on' : ''} onClick={() => { setSort(k); setSortOpen(false); }}>{sortLabel[k]}</button>)}
              </div>
            )}
          </div>
        </div>
        {!ordered.length
          ? <p class="comments-empty">{t('noMoreContent')}</p>
          : ordered.map(c => <Comment key={c.id} c={c} all={comments} onReply={reply} onLike={likeComment} onMenu={setCommentMenu} uid={uid} />)}
      </section>
      {/* The comment input in the bottom bar: `children` beside it, or while
          typing emoji and Cloud Service. */}
      <div class="comment-bar" ref={bar}>
        {active && pending.length > 0 && (
          <div class="cb-previews">
            {pending.map(url => (
              <span class="cb-thumb" key={url}>
                {isVideoUrl(url) ? <video src={`${currentUrl(url)}#t=0.1`} preload="metadata" muted playsInline /> : <img src={currentUrl(url)} alt="" />}
                <button type="button" aria-label={t('delete')} onMouseDown={keepFocus} onClick={() => removeImage(url)}><Icon name="close" size={13} color="#fff" /></button>
              </span>
            ))}
          </div>
        )}
        {active && emojiOpen && (
          <div class="cb-emoji">
            {EMOJIS.map(e => <button key={e} type="button" onMouseDown={keepFocus} onClick={() => insertText(e)}>{e}</button>)}
          </div>
        )}
        <form class="cb-row" onSubmit={send}>
          <div class="cb-field">
            <input ref={input} value={draft} placeholder={t('writeComment')} enterkeyhint="send"
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onInput={e => setDraft(e.currentTarget.value)} />
          </div>
          {active
            ? <>
                <button type="button" class="cb-btn" aria-label="Emoji" onMouseDown={keepFocus} onClick={() => setEmojiOpen(o => !o)}><Icon name="emojiOutlined" size={21} color="#bb69fb" /></button>
                <button type="button" class="cb-btn" aria-label={t('cloudStorage')} onMouseDown={keepFocus} onClick={() => setPicking(true)}><Icon name="cloudOutlined" size={21} color="#bb69fb" /></button>
              </>
            : children}
          {draft.trim() && <button type="submit" class="cb-btn" aria-label={t('send')} onMouseDown={keepFocus}><Icon name="arrowUp" size={21} color="#bb69fb" /></button>}
        </form>
      </div>
      {picking && <CloudPicker onClose={() => setPicking(false)} onPick={addPicks} />}
      {commentMenu && (
        <ActionSheet onClose={() => setCommentMenu(null)} options={[
          { label: t('reply'), onClick: () => reply(commentMenu) },
          commentMenu.user_id === uid && { label: t('deleteComment'), onClick: () => deleteComment(commentMenu) },
          { label: t('reportComment'), onClick: () => openReport('comment', commentMenu.id, commentMenu.content) },
        ]} />
      )}
    </>
  );
}
