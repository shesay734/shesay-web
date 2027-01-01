import { useEffect, useState } from 'preact/hooks';
import { goBack } from '../../router.js';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { toast } from '../../ui.js';
import { restrictionMessage } from '../../restrictions.js';
import { untilSent } from '../../pendingUploads.js';
import { useAutosave } from '../../autosave.js';
import { VersionHistory } from '../../components/VersionHistory.jsx';

// chapter_editor_page.dart: title and text of the author's own chapter.
// Save keeps the edit (a listed chapter stays as readers have it); List
// submits it for review (save_novel_chapter_edit), as in the app.
// What is written is saved by itself.
// l10n: submittedReview publishSuccess savedToDrafts publishRetry saveRetry
export default function ChapterEdit({ id, chapter }) {
  const [row, setRow] = useState(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sb.from('publication_chapters').select('id,title,content,pending_content,status,author_id,publication_id,chapter_num,publication_chapter_drafts(title,content)').eq('id', chapter).maybeSingle().then(({ data }) => {
      if (!data) { setRow(false); return; }
      // Someone else's chapter is never edited here: it opens in the reader.
      if (data.author_id !== session()?.user?.id) { location.replace(`#/publication/${id}/chapter/${chapter}?type=novel`); return; }
      const draft = Array.isArray(data.publication_chapter_drafts) ? data.publication_chapter_drafts[0] : data.publication_chapter_drafts;
      setRow(data);
      setTitle(draft?.title ?? data.title ?? '');
      setContent(draft?.content ?? data.pending_content ?? data.content ?? '');
    });
  }, [chapter]);
  const signature = row ? `${title.trim()}\n${content.trim()}` : null;
  const autosave = useAutosave(signature, async leaving => {
    if (!signature.trim()) return;
    const request = sb.rpc('autosave_novel_chapter', { target_chapter_id: chapter, edited_title: title.trim(), edited_content: content.trim() });
    const { error } = await (leaving ? untilSent(request) : request);
    if (error) throw error;
  });
  if (row === false) return <p class="empty">{t('loadFailed')}</p>;
  if (!row) return <div class="page-loading"><span class="spinner" /></div>;

  const save = async publish => {
    if (busy) return;
    const head = title.trim(), body = content.trim();
    if (!head && !body) { toast(t('enterContent')); return; }
    if (publish && !body) { toast(t('enterContent')); return; }
    if (publish && row.status === 'listed' && head === (row.title || '').trim() && body === (row.content || '').trim()) { toast(t('noChangesToSubmit')); return; }
    setBusy(true);
    await autosave.idle();
    const { error } = await sb.rpc('save_novel_chapter_edit', { target_chapter_id: chapter, edited_title: head, edited_content: body, submit_for_review: publish });
    setBusy(false);
    if (error) { toast(restrictionMessage(error) || t(publish ? 'publishRetry' : 'saveRetry')); return; }
    autosave.stop();
    // A version that already passed review is live again at once.
    const { data } = publish ? await sb.from('publication_chapters').select('status').eq('id', chapter).maybeSingle() : {};
    const waiting = publish && data?.status !== 'listed';
    if (waiting) sb.functions.invoke('moderate-content', { body: { kind: 'text', chapter_id: chapter } }).catch(() => {});
    toast(t(!publish ? 'savedToDrafts' : waiting ? 'submittedReview' : 'publishSuccess'));
    goBack(`/publication/${id}/manage`);
  };
  return (
    <div class="write-page">
      <div class="write-head chapter">
        <span>{row.chapter_num}</span>
        <input value={title} placeholder={t('enterChapterTitle')} onInput={e => setTitle(e.currentTarget.value)} />
        <VersionHistory type="novel" id={chapter} onRestore={v => { setTitle(v.title); setContent(v.content); }} />
      </div>
      <textarea class="chapter-text" value={content} placeholder={t('enterChapterContent')} onInput={e => setContent(e.currentTarget.value)} />
      <div class="ed-bar">
        <span class="spacer" />
        <button type="button" class="pill-btn outline" disabled={busy} onClick={() => save(false)}>{t('save')}</button>
        <button type="button" class="pill-btn black" disabled={busy} onClick={() => save(true)}>{t('bringOnlineAction')}</button>
      </div>
    </div>
  );
}
