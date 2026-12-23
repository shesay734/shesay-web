import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { toast } from '../ui.js';
import { Icon } from '../icons.jsx';

// private_message_page.dart: a message from the administrators. When they
// allowed replies the page is a small chat with an input box; otherwise the
// box is not shown at all. Opening it clears the "New message" badge.
export default function PrivateMessage({ sendId }) {
  const [thread, setThread] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const end = useRef(null);
  const load = async () => {
    const { data, error } = await sb.rpc('get_private_message_thread', { p_send_id: sendId });
    if (error || !data || typeof data !== 'object' || !data.send) { if (!thread) setUnavailable(true); return; }
    sb.rpc('mark_private_message_seen', { p_send_id: sendId }).then(() => {}, () => {});
    setThread(data);
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' }));
  };
  useEffect(() => { load(); }, [sendId]);
  const reply = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    const { error } = await sb.rpc('reply_private_message', { p_send_id: sendId, p_content: content });
    setSending(false);
    if (error) { toast(t('opFailed')); return; }
    setText('');
    load();
  };
  const canReply = thread?.send?.allow_reply === true;
  return (
    <div class="pm-page">
      <h1 class="page-title">{t('privateMessageTitle')}</h1>
      {unavailable ? <p class="empty">{t('privateMessageUnavailable')}</p> : !thread ? <div class="page-loading"><span class="spinner" /></div> : (
        <div class="pm-list">
          <div class="pm-bubble">{thread.send.content || ''}</div>
          {(thread.replies || []).map((r, i) => <div key={i} class={`pm-bubble${r.from_admin !== true ? ' mine' : ''}`}>{r.content || ''}</div>)}
          <div ref={end} />
        </div>
      )}
      {thread && canReply && (
        <form class="pm-input" onSubmit={e => { e.preventDefault(); reply(); }}>
          <input value={text} maxLength={2000} placeholder={t('privateMessageReplyHint')} onInput={e => setText(e.currentTarget.value)} />
          <button type="submit" class={!text.trim() || sending ? 'off' : ''} aria-label={t('send')}><Icon name="arrowUp" size={22} color="#fff" /></button>
        </form>
      )}
    </div>
  );
}
