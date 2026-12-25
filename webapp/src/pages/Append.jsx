import { useEffect, useRef, useState } from 'preact/hooks';
import { hashQuery } from '../router.js';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { CloudPicker } from '../components/CloudPicker.jsx';
import { CloudFilePicker } from '../components/CloudFilePicker.jsx';
import { toast } from '../ui.js';
import { restrictionMessage } from '../restrictions.js';

// append_editor_page.dart: a follow-up to the author's own report. Save
// keeps it in Drafts and stays here; Bring online lists it and starts the
// same review as the app.
// l10n: updateSubmitted savedToDrafts
export default function Append({ postId }) {
  const [content, setContent] = useState('');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const area = useRef(null);
  // Made here once: a second tap hits the same record, never a second update.
  const newId = useRef(crypto.randomUUID());
  // ?update= opens a follow-up draft from Drafts.
  const draft = hashQuery().get('update');
  const saved = useRef(draft);
  const [loading, setLoading] = useState(!!draft);
  useEffect(() => {
    if (!draft) return;
    sb.from('post_updates').select('content').eq('id', draft).maybeSingle().then(({ data }) => { setContent(data?.content || ''); setLoading(false); });
  }, []);

  const insertImages = urls => {
    setPicking(false);
    const el = area.current;
    const at = el ? el.selectionStart ?? content.length : content.length;
    const block = urls.map(u => (u.startsWith('![') || u.startsWith('[') ? u : `![](${u})`)).join('\n');
    const before = content.slice(0, at), after = content.slice(at);
    setContent(`${before}${before && !before.endsWith('\n') ? '\n' : ''}${block}\n${after}`);
  };

  const save = async publish => {
    if (busy) return;
    const text = content.trim();
    if (!text) { toast(t('enterContent')); return; }
    setBusy(true);
    try {
      const status = publish ? 'listed' : 'delisted';
      const id = saved.current || newId.current;
      if (saved.current) {
        const { error } = await sb.from('post_updates').update({ content: text, status }).eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await sb.from('post_updates').insert({ id, post_id: postId, content: text, status, author_id: uid() });
        if (error && error.code !== '23505') throw error;
        if (!publish) saved.current = id;
      }
      if (publish) sb.functions.invoke('moderate-content', { body: { kind: 'text', update_id: id } }).catch(() => {});
      toast(t(publish ? 'updateSubmitted' : 'savedToDrafts'));
      if (publish) location.hash = `/post/${postId}`;
    } catch (error) {
      toast(restrictionMessage(error) || t('saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div class="page-loading"><span class="spinner" /></div>;
  return (
    <div class="write-page">
      <h1 class="page-title">{t('append')}</h1>
      <textarea ref={area} class="write-body" value={content} placeholder={t('markdownBody')} onInput={e => setContent(e.currentTarget.value)} />
      <div class="write-tools">
        <button class="pill-btn ghost" onClick={() => setPicking(true)}>{t('uploadImage')}</button>
        <button class="pill-btn ghost" onClick={() => setPicking('file')}>{t('insertFileAction')}</button>
        <span class="spacer" />
        <button class="pill-btn ghost" disabled={busy} onClick={() => save(false)}>{t('save')}</button>
        <button class="pill-btn solid" disabled={busy} onClick={() => save(true)}>{t('bringOnlineAction')}</button>
      </div>
      {picking === 'file' && <CloudFilePicker onClose={() => setPicking(false)} onPick={insertImages} />}
      {picking === true && <CloudPicker max={9} onClose={() => setPicking(false)} onPick={insertImages} />}
    </div>
  );
}
