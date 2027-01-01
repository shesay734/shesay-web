import { useEffect, useRef, useState } from 'preact/hooks';
import { goBack } from '../router.js';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { put, token } from '../cloud.js';
import { mediaView } from '../media.js';
import { previewText } from '../format.js';
import { toast } from '../ui.js';

// report_page.dart: one page for every kind of report. The item's words
// (and small pictures) come from the page that opened it.
const BUCKET = 'report-evidence';
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;
// l10n: reportCategoryAd reportCategoryAbuse reportCategorySensational reportCategoryFabricated reportCategoryRedirect reportCategoryLinks reportCategoryGore reportCategoryCsae reportCategoryCopyright reportCategoryOther
const CATEGORIES = [['advertising', 'reportCategoryAd'], ['abuse', 'reportCategoryAbuse'], ['sensational', 'reportCategorySensational'], ['fabricated', 'reportCategoryFabricated'], ['redirect', 'reportCategoryRedirect'], ['links', 'reportCategoryLinks'], ['gore', 'reportCategoryGore'], ['csae', 'reportCategoryCsae'], ['copyright', 'reportCategoryCopyright'], ['other', 'reportCategoryOther']];
// l10n: post comment image reportTargetFile publication reportTargetChapter reportTargetMessage
const TARGET = { post: 'post', comment: 'comment', image: 'image', file: 'reportTargetFile', publication: 'publication', novel: 'reportTargetChapter', tea_room_message: 'reportTargetMessage' };

// The opening page leaves the item's words here (kept across a reload).
export function openReport(type, id, title) {
  try { sessionStorage.setItem(`report-target:${type}:${id}`, String(title || '')); } catch (_) {}
  location.hash = `/report/${type}/${id}`;
}

function Preview({ value, type }) {
  const image = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  const media = [...value.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|<!--video:([^>\s]+)-->/g)].map(m => ({ url: m[1] || m[2], video: !m[1] })).filter(m => mediaView(m.url) !== 'hidden');
  const typed = value.replace(image, ' ').replace(/<!--video:[^>\s]+-->/g, ' ');
  // Written with Markdown: the words without the marks.
  const words = (['post', 'novel'].includes(type) ? previewText(typed) : typed).replace(/\s+/g, ' ').trim();
  return (
    <div class="report-preview">
      {words && <div class="report-words">{words}</div>}
      {media.length > 0 && <div class="report-thumbs">{media.map(m => m.video ? <video key={m.url} src={m.url} muted preload="metadata" /> : <img key={m.url} src={m.url} alt="" />)}</div>}
    </div>
  );
}

export default function Report({ type, id }) {
  const label = t(TARGET[type] || 'comment');
  const [title] = useState(() => { try { return sessionStorage.getItem(`report-target:${type}:${id}`) || ''; } catch (_) { return ''; } });
  const [category, setCategory] = useState(null);
  const [reason, setReason] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [accent, setAccent] = useState('#000');
  const input = useRef(null);

  useEffect(() => {
    sb.from('profiles').select('theme_color').eq('id', uid()).maybeSingle().then(({ data }) => {
      const tc = data?.theme_color || 'black';
      setAccent(['purple', 'pink', 'blue', 'green'].includes(tc) ? '#bb69fb' : '#000');
    });
  }, []);

  const pick = async e => {
    const picked = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!picked.length) return;
    if (files.length + picked.length > MAX_FILES) { toast(t('reportEvidenceTooMany')); return; }
    if (picked.some(f => f.size > MAX_BYTES)) { toast(t('reportEvidenceTooLarge')); return; }
    setBusy(true);
    try {
      for (const file of picked) {
        const path = `${uid()}/${Date.now() * 1000}-${file.name.replace(/[\\/]/g, '_')}`;
        await put(BUCKET, path, file, 'application/octet-stream');
        setFiles(list => [...list, { name: file.name, path, size: file.size }]);
      }
    } catch (_) { toast(t('uploadFailed')); } finally { setBusy(false); }
  };
  const remove = async file => {
    setFiles(list => list.filter(f => f !== file));
    // Left-over files are removed after 30 days anyway.
    fetch('https://media.shesayllc.com/api/delete', { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ bucket: BUCKET, paths: [file.path] }) }).catch(() => {});
  };
  const submit = async () => {
    if (!category) { toast(t('selectReportCategory')); return; }
    setBusy(true);
    const row = { kind: 'report', content_type: type, content_id: id, violation_type: category, report_reason: reason.trim(), reporter_id: uid() };
    if (category === 'copyright' && files.length) row.evidence_files = files;
    const { error } = await sb.from('report_appeals').insert(row);
    setBusy(false);
    // 23505: the person's earlier report on it is still waiting.
    if (error) { toast(t(error.code === '23505' ? 'reportAlreadyPending' : 'reportFailed')); return; }
    toast(t('reportSubmitted'));
    goBack();
  };

  return (
    <div class="report-page">
      <h1 class="page-title">{t('reportTitle', { target: label })}</h1>
      {title && <div class="report-target"><span class="capsule">{label}</span><Preview value={title} type={type} /></div>}
      <div class="report-label">{t('violationCategory')}</div>
      <div class="capsules">
        {CATEGORIES.map(([key, word]) => (
          <button key={key} class="capsule" style={category === key ? { background: accent, color: '#fff' } : null} onClick={() => setCategory(key)}>{t(word)}</button>
        ))}
      </div>
      {category === 'copyright' && <div class="report-notice">{t('copyrightComplaintNotice')}</div>}
      <div class="report-label">{t('detailedDescriptionOptional')}</div>
      <div class="report-reason">
        <textarea rows={3} maxLength={150} value={reason} placeholder={t('additionalDescHint')} onInput={e => setReason(e.currentTarget.value)} />
        <span class="report-count">{reason.length}/150</span>
      </div>
      {category === 'copyright' && (
        <div class="report-files">
          <button class="capsule" disabled={busy} onClick={() => input.current.click()}>{t('uploadFileAction')}</button>
          <input ref={input} type="file" multiple hidden onChange={pick} />
          {files.map(f => (
            <div class="report-file" key={f.path}><span>🔗 {f.name}</span><button disabled={busy} aria-label={t('delete')} onClick={() => remove(f)}>×</button></div>
          ))}
        </div>
      )}
      <div class="report-submit">
        <button style={{ background: category ? accent : '#e0e0e0' }} disabled={busy || !category} onClick={submit}>{t('submitReport')}</button>
      </div>
    </div>
  );
}
