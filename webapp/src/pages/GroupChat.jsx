import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { relativeTime, dateTime } from '../format.js';
import { currentUrl, loadVerdicts, mediaView, onVerdicts } from '../media.js';
import { needsTranslation, translationByDefault, translate } from '../translate.js';
import { toast } from '../ui.js';
import { Avatar } from '../components/Avatar.jsx';
import { RoomAvatar } from '../components/RoomAvatar.jsx';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { mediaMarkdown } from '../editorTools.js';
import { stored } from '../pendingUploads.js';
import { choose } from '../components/dialogs.jsx';
import { Icon } from '../icons.jsx';
import { openReport } from './Report.jsx';
import { list, displayName } from '../groups.js';
import { restrictionMessage } from '../restrictions.js';

// tea_room_chat_page.dart: the group's chat. The newest 30 messages come
// with my profile, my restrictions and the senders' profiles in one call
// (get_tea_room_chat); older ones load 30 at a time when scrolling up; new,
// changed and removed messages arrive live. Sending is optimistic with the
// message's own id, so a repeated tap can never send twice.
// l10n: user quote withdraw reportViolation saySomething sendFailed uploadFailed withdrawFailed joinTeaRoomToChat
// l10n: roomUnavailable loadFailed retryAction groupFallbackName quoteContent showOriginal showTranslation cloudStorage send
// l10n: accountBannedPermanent accountBannedUntil chatBannedPermanent chatBannedUntil roomBanned teaRoomBannedUntil

const PAGE = 30;
const EMOJIS = ['😀', '😂', '🥹', '😍', '😢', '😡', '👍'];
const VIDEO_ONLY = /^<!--video:([^>\s]+)-->$/;
const IMAGE_ONLY = /^!\[[^\]]*\]\(([^)]+)\)$/;
const LINKS = /\[(🔗|📁)\s?([^\]]*)\]\(([^)]+)\)/gu;
const mediaOnly = content => { const c = String(content || '').trim(); return VIDEO_ONLY.test(c) || IMAGE_ONLY.test(c); };
// The words of a message: no pictures, videos or Cloud links.
const words = content => String(content || '')
  .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
  .replace(/<!--video:[^>\s]+-->/g, '')
  .replace(LINKS, '')
  .trim();
const urlsOf = content => [
  ...[...String(content || '').matchAll(/!\[[^\]]*\]\(([^)]+)\)|<!--video:([^>\s]+)-->/g)].map(m => m[1] || m[2]),
  ...[...String(content || '').matchAll(LINKS)].map(m => m[3]),
];
const draftKey = id => `shesay-web-draft:group_chat:${id}`;

// LinkifiedText: web addresses in a message open in a new tab.
function Linkified({ text }) {
  const parts = String(text || '').split(/(https?:\/\/[^\s<>"]+)/g);
  return <span class="chat-text">{parts.map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a> : p))}</span>;
}

function ChatImage({ url, content }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span class="chat-text">{content}</span>;
  return <a class="chat-media" href={url} target="_blank" rel="noopener"><img src={currentUrl(url)} alt="" loading="lazy" onError={() => setBroken(true)} /></a>;
}

// _buildMessageContent: a video, a picture, Cloud links (as chips under
// their words) or text. Pictures, videos and links still in review or
// rejected are hidden from the others and marked for their uploader
// (ReviewedMedia; no second mark when the message itself failed).
function Content({ content, failed }) {
  const c = String(content || '').trim();
  const mark = url => (!failed && mediaView(url) === 'marked' ? <span class="violation-mark">!</span> : null);
  const video = VIDEO_ONLY.exec(c);
  if (video) {
    if (mediaView(video[1]) === 'hidden') return null;
    return <span class="chat-media-wrap"><video class="chat-media" src={currentUrl(video[1])} controls preload="metadata" playsInline />{mark(video[1])}</span>;
  }
  const image = IMAGE_ONLY.exec(c);
  if (image) {
    if (mediaView(image[1]) === 'hidden') return null;
    return <span class="chat-media-wrap"><ChatImage url={image[1]} content={c} />{mark(image[1])}</span>;
  }
  const links = [...c.matchAll(LINKS)];
  if (links.length) {
    const text = words(c);
    return (
      <span class="chat-links">
        {text && <Linkified text={text} />}
        <span class="chat-chips">
          {links.filter(m => mediaView(m[3]) !== 'hidden').map(m => (
            <span key={m[3]} class="chat-chip-wrap"><a class="cloud-link chat-chip" href={m[3]} target="_blank" rel="noopener">{m[1]} {m[2].trim()}</a>{mark(m[3])}</span>
          ))}
        </span>
      </span>
    );
  }
  return <Linkified text={content} />;
}

// One bubble; the first of a run from one person carries the name, the time
// and (for others' runs) Original/Translation. Long press or right click
// opens Quote / Withdraw / Report.
function Bubble({ m, mine, first, profile, shown, toggle, onVisible, onMenu }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') { onVisible(); return; }
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { io.disconnect(); onVisible(); } });
    io.observe(node);
    return () => io.disconnect();
  }, []);
  const press = useRef(null);
  const menu = e => { e.preventDefault(); if (press.current) clearTimeout(press.current.timer); press.current = null; onMenu(); };
  const hold = {
    onContextMenu: menu,
    onTouchStart: e => { const p = e.touches[0]; press.current = { x: p.clientX, y: p.clientY, timer: setTimeout(() => { press.current = null; onMenu(); }, 500) }; },
    onTouchMove: e => { const q = press.current, p = e.touches[0]; if (q && (Math.abs(p.clientX - q.x) > 10 || Math.abs(p.clientY - q.y) > 10)) { clearTimeout(q.timer); press.current = null; } },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current.timer); press.current = null; },
  };
  const nickname = (profile?.nickname || '').trim() || t('user');
  const failed = mine && m.review_failed === true;
  const quoted = m.quoted_content ? String(m.quoted_content) : '';
  const quotedText = `${m.quoted_sender_nickname || t('user')}：${quoted.length > 15 ? `${quoted.slice(0, 15)}…` : quoted}`;
  return (
    <div ref={ref} class={`msg${mine ? ' mine' : ''}${first ? '' : ' cont'}${m.__sending ? ' sending' : ''}`}>
      {first ? <Avatar url={profile?.avatar_url} size={38} onClick={() => m.sender_id && (location.hash = `/user/${m.sender_id}`)} /> : <span class="msg-gap" />}
      <div class="msg-main" {...hold}>
        {first && (
          <div class="msg-meta">
            {mine && <span class="msg-time">{relativeTime(m.created_at)}</span>}
            <span class="msg-name">{nickname}</span>
            {!mine && <span class="msg-time">{relativeTime(m.created_at)}</span>}
            {!mine && toggle}
          </div>
        )}
        <div class="msg-body">
          {failed && <span class="violation-mark msg-mark">!</span>}
          {mediaOnly(m.content)
            ? <Content content={m.content} failed={failed} />
            : <div class="msg-bubble"><Content content={shown} failed={failed} /></div>}
        </div>
        {quoted && <div class="msg-quote">{quotedText}</div>}
      </div>
    </div>
  );
}

export default function GroupChat({ id }) {
  const me = uid();
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const msgs = useRef([]);
  const update = fn => setMessages(current => { const next = fn(current); msgs.current = next; return next; });
  const [status, setStatus] = useState('loading'); // loading | ready | failed | unavailable
  const [restriction, setRestriction] = useState(null); // the text, while sending is blocked
  const restrictionRef = useRef(null);
  const [draft, setDraft] = useState(() => { try { return localStorage.getItem(draftKey(id)) || ''; } catch (_) { return ''; } });
  const [quoted, setQuoted] = useState(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [, rerender] = useState(0);
  const refresh = () => rerender(n => n + 1);
  const input = useRef(null);
  const profiles = useRef(new Map()); // id → profile, or null once looked up and not found
  const myProfile = useRef(null);
  const pending = useRef(new Set());
  const translations = useRef(new Map()); // message id → translated text
  const originals = useRef(new Map()); // message id → showing the original (true / false)
  const translating = useRef(new Set());
  const paging = useRef({ oldest: null, more: true, busy: false });
  const scrollReady = useRef(false);
  const keepPosition = useRef(null);
  const atBottom = useRef(true); // pictures get their height when they load: stay at the newest message
  const channel = useRef(null);

  const visibleToMe = m => m.review_failed !== true || String(m.sender_id) === me;
  const profileOf = m => (String(m.sender_id) === me ? myProfile.current || profiles.current.get(me) : profiles.current.get(String(m.sender_id)));
  const toBottom = () => requestAnimationFrame(() => scrollTo(0, document.documentElement.scrollHeight));

  // Senders not known yet are looked up once.
  async function hydrate(batch) {
    const ids = [...new Set(batch.map(m => m.sender_id && String(m.sender_id)).filter(Boolean))].filter(x => !profiles.current.has(x));
    if (!ids.length) return;
    try {
      const { data } = await sb.from('profiles').select('id,nickname,avatar_url').in('id', ids);
      ids.forEach(x => profiles.current.set(x, null));
      for (const p of data || []) profiles.current.set(String(p.id), p);
    } catch (_) { /* names fall back to "User" */ }
  }

  // The restriction told when sending is blocked (_chatRestrictionMessage).
  function restrictionText({ unavailable, accountBanned, accountUntil, chatBanned, chatUntil, roomUntil }) {
    if (unavailable) return t('roomUnavailable');
    if (accountBanned) return accountUntil ? t('accountBannedUntil', { date: dateTime(accountUntil) }) : t('accountBannedPermanent');
    if (chatBanned) return chatUntil ? t('chatBannedUntil', { date: dateTime(chatUntil) }) : t('chatBannedPermanent');
    if (!roomUntil) return t('roomBanned');
    return t('teaRoomBannedUntil', { time: dateTime(roomUntil) });
  }

  async function load() {
    const [{ data, error }, roomRow] = await Promise.all([
      sb.rpc('get_tea_room_chat', { p_room_id: id, p_page_size: PAGE }),
      sb.from('tea_rooms').select('id,name,avatar_url,owner_id').eq('id', id).maybeSingle(),
    ]);
    if (error) throw error;
    if (roomRow.data) setRoom(roomRow.data);
    const bundle = data && typeof data === 'object' ? data : {};
    const newestFirst = list(bundle.messages);
    const loaded = newestFirst.slice().reverse().filter(visibleToMe);
    newestFirst.forEach(m => { if (m.sender_id && !profiles.current.has(String(m.sender_id))) profiles.current.set(String(m.sender_id), null); });
    for (const p of list(bundle.sender_profiles)) if (p.id) profiles.current.set(String(p.id), p);
    const mine = bundle.my_profile && typeof bundle.my_profile === 'object' ? bundle.my_profile : null;
    if (mine) myProfile.current = { id: me, nickname: mine.nickname, avatar_url: mine.avatar_url };
    // Chat muted (scope chat), an account ban (any scope) or a group-chat ban.
    const r = bundle.restriction && typeof bundle.restriction === 'object' ? bundle.restriction : {};
    const active = r.active === true;
    const accountBanned = active && r.status === 'banned';
    const chatBan = r.area_bans && typeof r.area_bans === 'object' && r.area_bans.chat && typeof r.area_bans.chat === 'object' ? r.area_bans.chat : null;
    const date = raw => { const d = new Date(raw || ''); return Number.isNaN(d.getTime()) ? null : d; };
    const roomUntil = date(bundle.room_banned_until);
    const unavailable = bundle.room_available === false;
    const banned = (active && (r.status_scope === 'chat' || accountBanned)) || !!chatBan || !!roomUntil || unavailable;
    await hydrate(loaded);
    const serverIds = new Set(loaded.map(m => String(m.id)));
    update(current => [...loaded, ...current.filter(m => m.__sending && !serverIds.has(String(m.id)))]);
    paging.current = { oldest: newestFirst.length ? newestFirst[newestFirst.length - 1].created_at : null, more: newestFirst.length === PAGE, busy: false };
    const text = banned ? restrictionText({ unavailable, accountBanned, accountUntil: date(r.status_until), chatBanned: !accountBanned && !!chatBan, chatUntil: chatBan && date(chatBan.until), roomUntil }) : null;
    restrictionRef.current = text;
    setRestriction(text);
    setStatus(unavailable ? 'unavailable' : 'ready');
    toBottom();
    requestAnimationFrame(() => requestAnimationFrame(() => { scrollReady.current = true; }));
    subscribe();
  }

  async function loadChat() {
    try { await load(); } catch (_) { if (!msgs.current.length) setStatus('failed'); }
  }

  // New and changed messages, and removed ones (removals carry only the id
  // and cannot be filtered by group).
  function subscribe() {
    if (channel.current) sb.removeChannel(channel.current);
    channel.current = sb.channel(`tea_room:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tea_room_messages', filter: `room_id=eq.${id}` }, p => onNew(p.new))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tea_room_messages', filter: `room_id=eq.${id}` }, p => onUpdated(p.new))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'tea_room_messages' }, p => onDeleted(p.old))
      .subscribe();
  }

  async function onNew(row) {
    if (!row || row.moderation_removed_at != null || !visibleToMe(row)) return;
    const key = String(row.id);
    if (msgs.current.some(m => String(m.id) === key)) {
      update(current => current.map(m => { if (String(m.id) !== key) return m; const merged = { ...m, ...row }; delete merged.__sending; return merged; }));
      return;
    }
    await hydrate([row]);
    if (msgs.current.some(m => String(m.id) === key)) return;
    update(current => [...current, row]);
    toBottom();
  }
  function onDeleted(old) {
    const key = old && String(old.id);
    if (!key || !msgs.current.some(m => String(m.id) === key)) return;
    update(current => current.filter(m => String(m.id) !== key));
  }
  function onUpdated(row) {
    if (!row?.id) return;
    const key = String(row.id);
    // Item 167: a message shows to the others once its check passes; a failed
    // one stays, marked, for its writer alone.
    if (row.review_failed === true) {
      if (!visibleToMe(row)) { update(current => current.filter(m => String(m.id) !== key)); return; }
      update(current => current.map(m => (String(m.id) === key ? { ...m, review_failed: true } : m)));
      return;
    }
    if (row.moderation_removed_at == null) { if (row.review_pending === false) onNew(row); return; }
    update(current => current.filter(m => String(m.id) !== key));
  }

  useEffect(() => {
    loadChat();
    // Live updates stop while the tab is in the background and don't replay
    // what was missed: the newest page is read again on return.
    const onVisible = () => { if (document.visibilityState === 'visible') loadChat(); };
    document.addEventListener('visibilitychange', onVisible);
    const offVerdicts = onVerdicts(refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      offVerdicts();
      if (channel.current) sb.removeChannel(channel.current);
    };
  }, [id]);

  useEffect(() => { document.title = room ? `${displayName(room)} · SheSay` : 'SheSay'; }, [room]);
  useEffect(() => { try { if (draft) localStorage.setItem(draftKey(id), draft); else localStorage.removeItem(draftKey(id)); } catch (_) {} }, [draft]);
  useEffect(() => { loadVerdicts(messages.flatMap(m => urlsOf(m.content))).catch(() => {}); }, [messages]);

  // Older messages when scrolling near the top; the view stays where it was.
  async function loadOlder() {
    const pg = paging.current;
    if (pg.busy || !pg.more || !msgs.current.length) return;
    const oldest = pg.oldest || msgs.current[0].created_at;
    if (!oldest) { pg.more = false; return; }
    pg.busy = true;
    try {
      const { data, error } = await sb.from('tea_room_messages')
        .select('id,content,created_at,sender_id,quoted_content,quoted_sender_nickname,review_failed')
        .eq('room_id', id).lt('created_at', oldest).order('created_at', { ascending: false }).limit(PAGE);
      if (error) throw error;
      const rows = data || [];
      const older = rows.slice().reverse().filter(visibleToMe);
      await hydrate(older);
      keepPosition.current = { height: document.documentElement.scrollHeight, y: scrollY };
      update(current => [...older, ...current]);
      if (rows.length) pg.oldest = rows[rows.length - 1].created_at;
      pg.more = rows.length === PAGE;
    } catch (_) { /* a later scroll can retry */ } finally { pg.busy = false; }
  }
  useLayoutEffect(() => {
    const keep = keepPosition.current;
    if (!keep) return;
    keepPosition.current = null;
    scrollTo(0, keep.y + document.documentElement.scrollHeight - keep.height);
  }, [messages]);
  useEffect(() => {
    const onScroll = () => {
      atBottom.current = scrollY + innerHeight >= document.documentElement.scrollHeight - 40;
      if (scrollReady.current && scrollY <= 160) loadOlder();
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, [id]);

  // Translation (item 205): own messages are never translated; others in
  // another language show the translation first when Language and
  // Translation says so, and the button beside a run's time switches it.
  const byDefault = translationByDefault();
  const isOwn = m => String(m.sender_id) === me;
  const showsOriginal = m => isOwn(m) || originals.current.get(String(m.id)) === true || (!byDefault && !originals.current.has(String(m.id)));
  const shownContent = m => (showsOriginal(m) ? m.content : translations.current.get(String(m.id)) || m.content);
  const translatable = m => {
    if (isOwn(m) || m.__sending) return false;
    const original = String(m.content || '').trim();
    const w = words(original);
    if (!/[\p{L}\p{N}]/u.test(w) || !needsTranslation(w)) return false;
    const tr = translations.current.get(String(m.id));
    return !byDefault || (tr != null && tr.trim() !== original);
  };
  function ensureTranslated(m) {
    if (!byDefault || isOwn(m) || m.__sending) return;
    const key = String(m.id);
    if (translations.current.has(key) || translating.current.has(key)) return;
    const content = String(m.content || '');
    const w = words(content);
    if (!/[\p{L}\p{N}]/u.test(w) || !needsTranslation(w)) { translations.current.set(key, content); return; }
    translating.current.add(key);
    translate(content).then(v => translations.current.set(key, v)).catch(() => translations.current.set(key, content))
      .finally(() => { translating.current.delete(key); refresh(); });
  }
  async function toggleRun(run) {
    const switchable = run.filter(translatable);
    if (!switchable.length) return;
    const toOriginal = !showsOriginal(switchable[0]);
    if (!toOriginal) {
      await Promise.all(switchable.map(async m => {
        const key = String(m.id), tr = translations.current.get(key);
        if (tr != null && tr !== m.content) return;
        try { translations.current.set(key, await translate(String(m.content || ''))); } catch (_) { /* stays as written */ }
      }));
    }
    switchable.forEach(m => originals.current.set(String(m.id), toOriginal));
    refresh();
  }

  // teaRoomMessageContent: a quote carries the translation when there is one.
  const quoteText = m => translations.current.get(String(m.id)) || String(m.content || '');

  // Sending (item 350): the bubble shows at once; the server row replaces it.
  function reconcile(clientId, row) {
    update(current => {
      const i = current.findIndex(m => String(m.id) === clientId);
      if (i >= 0) { const merged = { ...current[i], ...(row || {}) }; delete merged.__sending; return current.map((m, j) => (j === i ? merged : m)); }
      if (row && !current.some(m => String(m.id) === String(row.id))) return [...current, row];
      return current;
    });
  }
  function rollback(clientId, content, quote, restore) {
    update(current => current.filter(m => String(m.id) !== clientId));
    if (!restore) return;
    setDraft(d => (d.trim() ? d : content));
    if (quote) setQuoted(q => q || quote);
  }
  async function persist({ clientId, content, quote, restore, isMedia }) {
    const row = { id: clientId, room_id: id, sender_id: me, content };
    if (quote) { row.quoted_content = quoteText(quote); row.quoted_sender_nickname = (profileOf(quote)?.nickname || '').trim() || t('user'); }
    try {
      await stored(content);
      const { data, error } = await sb.from('tea_room_messages').insert(row).select();
      pending.current.delete(clientId);
      if (error) {
        // Already saved by an earlier attempt (the same id).
        if (error.code === '23505') { reconcile(clientId, null); return; }
        rollback(clientId, content, quote, restore);
        if (error.message === 'Tea room is banned') {
          await loadChat();
          toast(restrictionRef.current || t('roomBanned'));
          return;
        }
        toast(restrictionMessage(error) || (error.code === '42501' ? t('joinTeaRoomToChat') : t(isMedia ? 'uploadFailed' : 'sendFailed')));
        return;
      }
      reconcile(clientId, Array.isArray(data) ? data[0] : null);
    } catch (e) {
      pending.current.delete(clientId);
      rollback(clientId, content, quote, restore);
      toast(restrictionMessage(e) || t(isMedia ? 'uploadFailed' : 'sendFailed'));
    }
  }
  function optimistic(content, quote) {
    const clientId = crypto.randomUUID();
    const m = { id: clientId, room_id: id, sender_id: me, content, created_at: new Date().toISOString(), __sending: true };
    if (quote) { m.quoted_content = quoteText(quote); m.quoted_sender_nickname = (profileOf(quote)?.nickname || '').trim() || t('user'); }
    pending.current.add(clientId);
    update(current => [...current, m]);
    toBottom();
    return clientId;
  }
  function send(e) {
    e?.preventDefault();
    if (restrictionRef.current) { toast(restrictionRef.current); return; }
    const content = draft.trim();
    if (!content || !me) return;
    const quote = quoted;
    setDraft('');
    setQuoted(null);
    const clientId = optimistic(content, quote);
    persist({ clientId, content, quote, restore: true, isMedia: false });
  }
  function openPicker() {
    if (restrictionRef.current) { toast(restrictionRef.current); return; }
    setPicking(true);
  }
  function picked([item]) {
    setPicking(false);
    setEmojiOpen(false);
    if (!me) return;
    const content = item.markdown || mediaMarkdown(item.url);
    const clientId = optimistic(content, null);
    persist({ clientId, content, quote: null, restore: false, isMedia: true });
  }
  async function withdraw(m) {
    const { data, error } = await sb.from('tea_room_messages').delete().eq('id', m.id).select('id');
    // Only the sender can withdraw, within 3 minutes (or once it failed its
    // check): a delete that matched nothing is not a success.
    if (error || !data?.length) { toast(t('withdrawFailed')); return; }
    loadChat();
  }
  async function openMenu(m) {
    const created = Date.parse(m.created_at || '');
    const canWithdraw = !m.__sending && isOwn(m) && (m.review_failed === true || (!Number.isNaN(created) && Date.now() - created < 3 * 60000));
    const choice = await choose([
      { label: t('quote'), value: 'quote' },
      canWithdraw && { label: t('withdraw'), value: 'withdraw' },
      { label: t('reportViolation'), value: 'report' },
    ]);
    if (choice === 'quote') { setQuoted(m); setTimeout(() => input.current?.focus(), 0); }
    else if (choice === 'withdraw') withdraw(m);
    else if (choice === 'report' && m.id) openReport('tea_room_message', m.id, m.content);
  }
  const insertText = value => {
    const el = input.current;
    const at = el && el.selectionStart != null ? el.selectionStart : draft.length;
    setDraft(draft.slice(0, at) + value + draft.slice(at));
    requestAnimationFrame(() => { if (!el) return; el.focus(); el.setSelectionRange(at + value.length, at + value.length); });
  };

  const infoHref = `#/group/${encodeURIComponent(id)}/info`;
  return (
    <div class="chat-page">
      <a class="chat-head" href={infoHref}>
        <RoomAvatar room={room} size={44} />
        <span class="chat-title">{room ? displayName(room) : ''}</span>
        <Icon name="chevronRight" size={20} color="#9e9e9e" />
      </a>
      {status === 'loading' && <div class="page-loading"><span class="spinner" /></div>}
      {status === 'failed' && (
        <div class="chat-failed"><p>{t('loadFailed')}</p><button class="pill-btn dark" onClick={() => { setStatus('loading'); loadChat(); }}>{t('retryAction')}</button></div>
      )}
      {status === 'unavailable' && <p class="empty">{t('roomUnavailable')}</p>}
      {status === 'ready' && (
        <div class="chat-list" onLoadCapture={() => { if (atBottom.current) toBottom(); }}>
          {messages.map((m, i) => {
            const sender = String(m.sender_id || '');
            const first = !sender || String(messages[i - 1]?.sender_id || '') !== sender;
            let toggle = null;
            if (first && !isOwn(m)) {
              const run = [m];
              for (let j = i + 1; j < messages.length && String(messages[j].sender_id || '') === sender; j++) run.push(messages[j]);
              const switchable = run.filter(translatable);
              if (switchable.length) toggle = <button class="msg-translate" onClick={() => toggleRun(run)}>{showsOriginal(switchable[0]) ? t('showTranslation') : t('showOriginal')}</button>;
            }
            return (
              <Bubble key={m.id} m={m} mine={isOwn(m)} first={first} profile={profileOf(m)} shown={shownContent(m)} toggle={toggle}
                onVisible={() => ensureTranslated(m)} onMenu={() => openMenu(m)} />
            );
          })}
        </div>
      )}
      {restriction && status !== 'unavailable' && <p class="chat-restriction">{restriction}</p>}
      <div class="comment-bar chat-bar">
        {quoted && (
          <div class="chat-quote">
            <span>{t('quoteContent', { content: quoteText(quoted) })}</span>
            <button type="button" aria-label={t('cancel')} onClick={() => setQuoted(null)}><Icon name="close" size={16} color="#757575" /></button>
          </div>
        )}
        {emojiOpen && (
          <div class="cb-emoji">
            {EMOJIS.map(e => <button key={e} type="button" onClick={() => insertText(e)}>{e}</button>)}
          </div>
        )}
        <form class="cb-row" onSubmit={send}>
          <div class="cb-field">
            <input ref={input} value={draft} placeholder={t('saySomething')} enterkeyhint="send" onInput={e => setDraft(e.currentTarget.value)} />
          </div>
          <button type="button" class="cb-btn" aria-label="Emoji" onClick={() => setEmojiOpen(o => !o)}><Icon name="emojiOutlined" size={21} color="#bb69fb" /></button>
          <button type="button" class="cb-btn" aria-label={t('cloudStorage')} onClick={openPicker}><Icon name="cloudOutlined" size={21} color="#bb69fb" /></button>
          {draft.trim() && <button type="submit" class="cb-btn" aria-label={t('send')}><Icon name="arrowUp" size={21} color="#bb69fb" /></button>}
        </form>
      </div>
      {picking && <CloudPicker max={1} onClose={() => setPicking(false)} onPick={picked} />}
    </div>
  );
}
