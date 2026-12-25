import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb, session } from '../../sb.js';
import { toast } from '../../ui.js';
import { restrictionMessage } from '../../restrictions.js';

// chapter_editor_page.dart: title and text of the author's own chapter.
// Save keeps the edit (a listed chapter stays as readers have it); List
// submits it for review (save_novel_chapter_edit), as in the app.
// l10n: submittedReview savedToDrafts publishRetry saveRetry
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
  if (row === false) return <p class="empty">{t('loadFailed')}</p>;
  if (!row) return <div class="page-loading"><span class="spinner" /></div>;

  const save = async publish => {
    if (busy) return;
    const head = title.trim(), body = content.trim();
    if (!head && !body) { toast(t('enterContent')); return; }
    if (publish && !body) { toast(t('enterContent')); return; }
    if (publish && row.status === 'listed' && head === (row.title || '').trim() && body === (row.content || '').trim()) { toast(t('noChangesToSubmit')); return; }
    setBusy(true);
    const { error } = await sb.rpc('save_novel_chapter_edit', { target_chapter_id: chapter, edited_title: head, edited_content: body, submit_for_review: publish });
    setBusy(false);
    if (error) { toast(restrictionMessage(error) || t(publish ? 'publishRetry' : 'saveRetry')); return; }
    if (publish) sb.functions.invoke('moderate-content', { body: { kind: 'text', chapter_id: chapter } }).catch(() => {});
    toast(t(publish ? 'submittedReview' : 'savedToDrafts'));
    history.back();
  };
  return (
    <div class="write-page">
      <input class="write-title chapter-title-input" value={title} placeholder={t('enterChapterTitle')} onInput={e => setTitle(e.currentTarget.value)} />
      <textarea class="write-body" value={content} placeholder={t('enterChapterContent')} onInput={e => setContent(e.currentTarget.value)} />
      <div class="write-tools">
        <span class="spacer" />
        <button class="pill-btn ghost" disabled={busy} onClick={() => save(false)}>{t('save')}</button>
        <button class="pill-btn solid" disabled={busy} onClick={() => save(true)}>{t('bringOnlineAction')}</button>
      </div>
    </div>
  );
}
