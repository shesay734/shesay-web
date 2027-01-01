import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { Avatar } from '../components/Avatar.jsx';
import { relativeTime } from '../format.js';
import { noticeTitle, noticeContent } from '../notificationL10n.js';
import { toast } from '../ui.js';
import { submitModerationAppeal, moderationAppealError, appealExpired } from '../appeals.js';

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

// messages_page.dart _openPost: posts open their page; publication notices
// open the publication's reader (at the new chapter for novels).
async function openPost(m) {
  const id = m.post_id;
  if (!id) { toast(t('notificationContentUnavailable')); return; }
  const { data, error } = await sb.from('reader_post_view').select('id,post_type').eq('id', id).maybeSingle();
  if (error) { toast(t('loadFailed')); return; }
  if (data && data.post_type !== 'publication') { go(`/post/${id}`); return; }
  // A comment on a paragraph opens that paragraph's comments.
  const { chapter_id: chapter, paragraph } = m.action_payload || {};
  go(chapter ? `/publication/${id}/chapter/${chapter}?type=novel${paragraph == null ? '' : `&paragraph=${paragraph}`}` : `/publication/${id}`);
}

// _openSystemAction: where an alert leads. Notices about subscriptions,
// refunds, the wallet, withdrawals and tax details stay in the app.
async function openSystemAction(m) {
  const p = m.action_payload || {};
  switch (m.action_type) {
    case 'publication_content_removed': if (p.removal_list_id) go(`/removal/${p.removal_list_id}`); return;
    case 'private_message': if (p.send_id) go(`/message/${p.send_id}`); return;
    case 'chapter_review': if (p.publication_id) go(`/publication/${p.publication_id}/chapter/${p.chapter_id}?type=novel`); return;
    case 'appeal_content': go(`/appeal/${m.id}`); return;
    case 'publication_submission_review': if (p.publication_id) go(`/publication/${p.publication_id}/review`); return;
    case 'post': await openPost(m); return;
    case 'edit_draft_post': {
      if (!m.post_id) return;
      const { data: post } = await sb.from('posts').select('id,post_type,published_at').eq('id', m.post_id).maybeSingle();
      if (!post) return;
      // A report that was published is never edited: its page lets the author list it again.
      if (post.post_type === 'report' && post.published_at) go(`/post/${post.id}`);
      else go(`/write/${post.post_type === 'daily' ? 'daily' : 'report'}?id=${post.id}`);
      return;
    }
    default:
  }
}

// Item 224: which alerts carry Appeal (or One-click appeal for seed accounts).
function appealOf(m) {
  const p = m.action_payload || {};
  const isContentAppeal = m.action_type === 'appeal_content';
  const moderation = p.event !== 'report_violation' && ('appealable' in p
    ? p.appealable === true
    : isContentAppeal || (m.action_type === 'edit_draft_post' && m.title === 'Review rejected'));
  const needed = p.appeal_status == null && !appealExpired(m) && (moderation || (isContentAppeal && p.event === 'report_violation'));
  return { isContentAppeal, moderation, needed, oneClick: moderation && p.one_click_appeal === true };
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
  const openMessage = m => {
    markRead([m.id]);
    if (m.type !== 'system') { if (m.post_id) openPost(m); return; }
    // Appeals and bans open only from the notice's button; tapping just marks read.
    if (m.action_type === 'appeal_content' || m.action_type === 'appeal_restriction') return;
    openSystemAction(m);
  };
  const appeal = async (e, m, a) => {
    e.stopPropagation();
    markRead([m.id]);
    if (!a.oneClick) { go(`/appeal/${m.id}`); return; }
    const p = m.action_payload || {};
    const contentId = String(p.content_id ?? p.post_id ?? m.post_id ?? '');
    if (!contentId) return;
    const { error } = await submitModerationAppeal({ contentType: p.content_type || 'post', contentId, messageId: m.id });
    toast(error ? moderationAppealError(error) : t('contentAppealSubmitted'));
    load();
  };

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
          <div class="note-head"><span class="note-title">{title}{m.action_type === 'private_message' && p.has_new_reply === true && <span class="note-new">{t('newMessageBadge')}</span>}</span><span class="note-time">{relativeTime(m.created_at)}</span></div>
          <div class="note-text">{text}{p.original_comment && m.type === 'interaction' && <span class="note-quote">{p.original_comment}</span>}
            {unread > 0 && <span class="note-badge">{size > 1 ? unread : ''}</span>}</div>
          {size === 1 && m.type === 'system' && (a => a.needed && (
            <div class="note-actions"><span role="button" tabIndex={0} class="note-action" onClick={e => appeal(e, m, a)}>{t(a.oneClick ? 'oneClickAppeal' : 'appeal')}</span></div>
          ))(appealOf(m))}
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
