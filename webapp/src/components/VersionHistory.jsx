import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { Sheet } from './Sheet.jsx';
import { sheet } from './dialogs.jsx';
import { BodyEditor } from './BodyEditor.jsx';
import { editorBody } from '../editorFormat.js';

// version_history_page.dart: the published versions of a daily post ('post')
// or a chapter ('novel'), newest first. Grey until there is one. onRestore
// gets the version, which only goes back into the editor.
const two = n => String(n).padStart(2, '0');
const timeOf = raw => { const d = new Date(raw || NaN); return isNaN(d) ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };

function Versions({ versions, chapter, done }) {
  const [open, setOpen] = useState(null);
  const [text, setText] = useState(null); // the open version, false when it can't be read
  const show = v => {
    setOpen(v); setText(null);
    sb.rpc('get_content_version', { p_version: v.id }).then(({ data, error }) => setText(error || !data ? false : { title: data.title || '', content: data.content || '' }));
  };
  if (!open) {
    return (
      <Sheet title={t('versionHistory')} onClose={() => done(null)}>
        <div class="version-list">
          {versions.map(v => (
            <button key={v.id} type="button" class="version-row" onClick={() => show(v)}>
              <span class="version-time">{timeOf(v.published_at)}{v.restored_from && <small>{t('restoredFrom', { time: timeOf(v.restored_from) })}</small>}</span>
              <span>{t('novelWordCount', { count: v.word_count || 0 })}</span>
              <span>{t('versionNumber', { number: v.version_no })}</span>
              <span>{t('folderItemsImages', { count: v.image_count || 0 })}</span>
            </button>
          ))}
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={t('versionNumber', { number: open.version_no })} onClose={() => done(null)} confirmLabel={t('restoreVersion')} confirmDisabled={!text || open === versions[0]} onConfirm={() => done(text)}>
      <div class="version-text">
        {text === null ? <div class="page-loading small"><span class="spinner" /></div>
          : text === false ? <p>{t('loadFailed')}</p>
            : chapter ? <><h4>{text.title}</h4><p>{text.content}</p></>
              : <BodyEditor viewOnly value={editorBody(text.content)} />}
      </div>
    </Sheet>
  );
}

export function VersionHistory({ type, id, onRestore }) {
  const [versions, setVersions] = useState([]);
  useEffect(() => { if (id) sb.rpc('get_content_versions', { p_type: type, p_id: id }).then(({ data }) => setVersions(data || [])); }, [id]);
  const open = async () => { const version = await sheet(done => <Versions versions={versions} chapter={type === 'novel'} done={done} />); if (version) onRestore(version); };
  return <button type="button" class="version-button" disabled={!versions.length} onClick={open}>{t('versionHistory')}</button>;
}
