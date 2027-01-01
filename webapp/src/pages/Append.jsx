import { useEffect, useRef, useState } from 'preact/hooks';
import { hashQuery, go } from '../router.js';
import { t } from '../i18n.js';
import { sb, uid, lostUploadsKnown } from '../sb.js';
import { asDraft, untilSent, usesPending } from '../pendingUploads.js';
import { editorClosed } from '../uploadNotice.js';
import { useAutosave } from '../autosave.js';
import { useUploads } from '../components/cloudItems.jsx';
import { BodyEditor } from '../components/BodyEditor.jsx';
import { editorBody, savedBody, pluginUnfinished } from '../editorFormat.js';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';

// append_editor_page.dart: a follow-up to the author's own report. Save
// keeps it in Drafts and stays here; Bring online lists it and starts the
// same review as the app. ?update= opens a follow-up from Drafts.
// l10n: updateSubmitted savedToDrafts
export default function Append({ postId }) {
  const draft = hashQuery().get('update');
  const id = useRef(draft || crypto.randomUUID()).current;
  const created = useRef(!!draft);
  const [content, setContent] = useState('');
  const [state, setState] = useState(draft ? 'loading' : 'ready');
  const [busy, setBusy] = useState(false);
  useUploads();
  const load = () => Promise.all([sb.from('post_updates').select('content').eq('id', draft).maybeSingle(), lostUploadsKnown()]).then(([{ data }]) => {
    if (!data) { setState('failed'); return; }
    setContent(editorBody(data.content)); setState('ready');
  });
  useEffect(() => { if (draft) load(); }, []);

  const body = savedBody(content);
  const uploading = usesPending(body);
  const signature = state === 'ready' ? `${uploading}${body}` : null;
  const store = async (mode, send) => {
    const status = mode === 'publish' ? 'listed' : 'delisted';
    const { error } = await send(created.current
      ? sb.from('post_updates').update({ content: body, ...(mode === 'auto' ? {} : { status }) }).eq('id', id)
      : sb.from('post_updates').insert({ id, post_id: postId, content: body, status, author_id: uid() }));
    if (error && error.code !== '23505') throw error;
    created.current = true;
  };
  const autosave = useAutosave(signature, async leaving => { if (body) await store('auto', request => asDraft(leaving ? untilSent(request) : request)); });

  const save = async publish => {
    if (busy) return;
    if (!body) { toast(t('enterContent')); return; }
    if (publish && pluginUnfinished(body)) { toast(t('pluginUnfinished')); return; }
    setBusy(true);
    const leave = () => { autosave.stop(); go(`/post/${postId}`); };
    let notice = null;
    try {
      await autosave.idle();
      if (!publish) {
        await store('save', asDraft);
        autosave.markSaved(signature);
        toast(t('savedToDrafts'));
        return;
      }
      if (uploading) { await store('auto', asDraft); notice = editorClosed(body); leave(); }
      await store('publish', notice ? untilSent : request => request);
      sb.functions.invoke('moderate-content', { body: { kind: 'text', update_id: id } }).catch(() => {});
      if (notice) { notice.done(); return; }
      toast(t('updateSubmitted'));
      leave();
    } catch (error) {
      if (notice) notice.failed(restrictionMessage(error) || t('publishRetry')); else toast(restrictionMessage(error) || t('saveFailed'));
    } finally { setBusy(false); }
  };

  if (state === 'failed') return <div class="empty">{t('loadFailed')}<div class="retry"><button class="capsule" onClick={() => { setState('loading'); load(); }}>{t('retryAction')}</button></div></div>;
  if (state === 'loading') return <div class="page-loading"><span class="spinner" /></div>;
  return (
    <div class="write-page">
      <div class="write-head"><h1>{t('append')}</h1></div>
      <BodyEditor value={content} onChange={setContent}
        actions={<>
          <button type="button" class="pill-btn black" disabled={busy} onClick={() => save(true)}>{t('bringOnlineAction')}</button>
          <button type="button" class="pill-btn outline" disabled={busy} onClick={() => save(false)}>{t('save')}</button>
        </>} />
    </div>
  );
}
