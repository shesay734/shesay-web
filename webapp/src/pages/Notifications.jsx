import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { Avatar } from '../components/Avatar.jsx';
import { relativeTime } from '../format.js';
import { noticeTitle, noticeContent } from '../notificationL10n.js';

// messages_page.dart: Alerts / Updates / Interactions. Alerts stack by title,
// Updates by kind, Interactions by sender; opening a stack lists it.
const TABS = [['system', 'notificationAlerts'], ['tracking', 'notificationUpdates'], ['interaction', 'notificationInteractions']];
// l10n: notificationAlerts notificationUpdates notificationInteractions

const stackKey = m => {
  const p = m.action_payload || {};
  if (m.type === 'tracking') return `t\u0000${p.kind || ''}`;
  if (m.type === 'interaction') return `i\u0000${(p.sender_nickname || '').trim()}`;
  return `s\u0000${(m.title || '').trim()}`;
};

function trackingSentence(p) {
  switch (p.kind) {
    case 'report_follow_up': return t('trackingReportFollowUp', { title: p.post_title || t('post') });
    case 'post_updated': return t('trackingPostUpdated');
    case 'author_new_content': return t('trackingAuthorNewContent');
    case 'publication_new_content': return t('trackingPublicationNewContent');
    case 'gallery_new_images': return t('trackingGalleryNewImages', { title: p.post_title || '', count: Number(p.count) || 1 });
    default: return p.post_title || t('post');
  }
}

export default function Notifications() {
  const [tab, setTab] = useState('system');
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null); // stack key

  const load = async () => {
    const { data, error } = await sb.from('messages')
      .select('id,recipient_id,sender_id,type,content,is_read,created_at,post_id,comment_id,title,action_type,action_payload')
      .eq('recipient_id', uid()).order('created_at', { ascending: false });
    setFailed(!!error);
    setList(data || []);
  };
  useEffect(() => { load(); }, []);

  const markRead = async ids => {
    const unread = ids.filter(id => list.find(m => m.id === id && !m.is_read));
    if (!unread.length) return;
    setList(l => l.map(m => (unread.includes(m.id) ? { ...m, is_read: true } : m)));
    await sb.from('messages').update({ is_read: true }).in('id', unread).eq('recipient_id', uid());
    dispatchEvent(new Event('notifications-read'));
  };
  const openMessage = m => { markRead([m.id]); if (m.post_id && m.type !== 'system') go(`/post/${m.post_id}`); };

  if (!list) return <div class="page-loading"><span class="spinner" /></div>;
  const ofTab = list.filter(m => m.type === tab);
  const stacks = [];
  const byKey = {};
  for (const m of ofTab) { const k = stackKey(m); if (!byKey[k]) { byKey[k] = []; stacks.push(k); } byKey[k].push(m); }
  const rows = open ? byKey[open] || [] : stacks.map(k => byKey[k][0]);

  const row = (m, stacked) => {
    const p = m.action_payload || {};
    const size = stacked ? byKey[stackKey(m)].length : 1;
    const unread = stacked ? byKey[stackKey(m)].filter(x => !x.is_read).length : (m.is_read ? 0 : 1);
    const onClick = () => (size > 1 ? (setOpen(stackKey(m)), markRead(byKey[stackKey(m)].map(x => x.id))) : openMessage(m));
    const title = m.type === 'system' ? (noticeTitle(m.title?.trim() || '') || t('systemNotice')) : m.type === 'tracking' ? t('trackingUpdates') : (p.sender_nickname || t('user'));
    const text = m.type === 'tracking' ? trackingSentence(p) : noticeContent(m.content || '');
    return (
      <button key={m.id} class="note-row" onClick={onClick}>
        {m.type === 'interaction' && <Avatar url={p.sender_avatar} size={36} />}
        <div class="note-main">
          <div class="note-head"><span class="note-title">{title}</span><span class="note-time">{relativeTime(m.created_at)}</span></div>
          <div class="note-text">{text}{p.original_comment && m.type === 'interaction' && <span class="note-quote">{p.original_comment}</span>}
            {unread > 0 && <span class="note-badge">{size > 1 ? unread : ''}</span>}</div>
        </div>
      </button>
    );
  };

  return (
    <div>
      <h1 class="page-title">{t('notificationTitle')}</h1>
      <div class="tabs">{TABS.map(([k, label]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => { setTab(k); setOpen(null); }}>{t(label)}</button>)}</div>
      {open && <button class="stack-back link" onClick={() => setOpen(null)}>{rows[0] ? (rows[0].type === 'system' ? noticeTitle(rows[0].title?.trim() || '') || t('systemNotice') : rows[0].type === 'tracking' ? t('trackingUpdates') : rows[0].action_payload?.sender_nickname) : ''} · {rows.length}</button>}
      {!rows.length && <p class="empty">{failed ? t('loadFailed') : t('noMessages')}</p>}
      {rows.map(m => row(m, !open))}
    </div>
  );
}
