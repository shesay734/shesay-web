import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { sb } from '../../sb.js';
import { currentUrl } from '../../media.js';
import { toast } from '../../ui.js';
import { Field } from '../../components/Field.jsx';
import { ToggleTile } from '../../components/Toggle.jsx';
import { CloudPicker } from '../../components/CloudPicker.jsx';
import { Sheet } from '../../components/Sheet.jsx';

// create_publication_page.dart in settings mode: cover, name, introduction,
// tags, type (fixed), who can submit, who can manage, member folders; Update,
// Split and List/Delist. Prices stay in the app (greyed); so do the
// invitation, manager and blocked-submitter lists.
// l10n: novel reportCollection imageCollection forum submitOnlySelf submitInvite submitAllReview submitDirectPublish
const TYPES = [['novel', 'novel'], ['report_collection', 'reportCollection'], ['gallery', 'imageCollection'], ['forum', 'forum']];
const SUBMIT = [['owner_only', 'submitOnlySelf'], ['invite_only', 'submitInvite'], ['all_review', 'submitAllReview'], ['all_direct', 'submitDirectPublish']];
const fail = error => error?.message || t('opFailed');

export default function PubSettings({ id }) {
  const [pub, setPub] = useState(null);
  const [form, setForm] = useState(null);
  const [tag, setTag] = useState('');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const load = async () => {
    const { data, error } = await sb.rpc('get_publication_editor_bundle', { target_publication_id: id });
    const row = data?.publication;
    if (error || !row) { setPub(false); return; }
    setPub(row);
    setForm({
      title: row.title || '', content: row.content || '', cover: row.cover_image_url || '', tags: Array.isArray(row.publication_tags) ? row.publication_tags : [],
      submit: row.submission_mode || 'owner_only', manage: row.management_mode || 'owner_only', folders: row.allow_member_folders === true,
    });
  };
  useEffect(() => { load(); }, [id]);
  if (pub === false) return <p class="empty">{t('loadFailed')}</p>;
  if (!pub || !form) return <div class="page-loading"><span class="spinner" /></div>;
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const delisted = pub.status !== 'listed';
  const addTag = () => { const v = tag.trim(); if (v && !form.tags.includes(v)) set({ tags: [...form.tags, v] }); setTag(''); };

  const update = async () => {
    if (busy) return;
    const title = form.title.trim(), content = form.content.trim();
    if (!title) { toast(t('publicationNameOrDescriptionMissing')); return; }
    if (title.length > 60) { toast(t('publicationNameTooLong')); return; }
    if (!form.cover) { toast(t('uploadCoverRatio')); return; }
    setBusy(true);
    const { error } = await sb.from('posts').update({
      title, content, cover_image_url: form.cover, post_type: 'publication', publication_tags: form.tags,
      submission_mode: form.submit, management_mode: form.manage, allow_member_folders: form.folders,
    }).eq('id', id).select('id').single();
    setBusy(false);
    if (error) { toast(fail(error)); return; }
    toast(t('opSuccess'));
    history.back();
  };
  const visibility = () => {
    const publish = delisted;
    setAsk({
      title: t(publish ? 'publishPublicationAction' : 'unpublishPublicationAction'), text: t(publish ? 'publishPublicationNote' : 'unpublishPublicationNote'),
      run: async () => {
        setBusy(true);
        try {
          if (publish) {
            if (!form.title.trim() || !form.content.trim() || !form.cover) { toast(t('publishRequiresFields')); return; }
            const { error } = await sb.from('posts').update({ title: form.title.trim(), content: form.content.trim(), cover_image_url: form.cover, publication_tags: form.tags }).eq('id', id).select('id').single();
            if (error) throw error;
          }
          const { error } = await sb.rpc('set_publication_visibility', { target_publication_id: id, should_publish: publish });
          if (error) throw error;
          setPub(p => ({ ...p, status: publish ? 'listed' : 'delisted' }));
          if (!publish) toast(t('unpublishedToDrafts'));
        } catch (error) { toast(error?.message || t('publicationStatusUpdateFailed')); } finally { setBusy(false); }
      },
    });
  };
  const split = async () => {
    setBusy(true);
    const { data, error } = await sb.rpc('get_publication_split_state', { target_publication_id: id });
    setBusy(false);
    if (error) { toast(t('splitStatusLoadFailed')); return; }
    const final = data?.has_other_publishers !== true;
    setAsk({
      title: t('splitAction'), text: t(final ? 'splitClearsSourcesNote' : 'splitNote'),
      run: async () => {
        setBusy(true);
        const { data: result, error: e } = await sb.rpc('dissolve_publication_by_author', { target_publication_id: id });
        setBusy(false);
        if (e) { toast(fail(e)); return; }
        toast(t(result?.final_split === true ? 'contentSourcesCleared' : 'publicationSplitByPublisher'));
        location.hash = '/drafts';
      },
    });
  };
  const row = (label, on, onClick, disabled) => (
    <button key={label} class={`option-row${on ? ' on' : ''}`} disabled={disabled} onClick={onClick}><span class="round-box" />{label}</button>
  );

  return (
    <div class="settings-page pub-settings">
      <h1 class="page-title">{t('publicationSettings')}</h1>
      <button class={`cover-pick${form.cover ? ' has' : ''}`} onClick={() => setPicking(true)}>
        {form.cover ? <img src={currentUrl(form.cover)} alt="" /> : <span>{t('clickUploadCover')}</span>}
      </button>
      <div class="pub-form">
        <Field label={t('publicationName')} value={form.title} maxLength={60} onInput={v => set({ title: v })} />
        <label class="field-line area"><span class="field-label">{t('publicationIntro')}</span><textarea rows={3} value={form.content} onInput={e => set({ content: e.currentTarget.value })} /></label>
        <Field label={t('publicationTags')} value={tag} onInput={setTag} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
          trailing={<button class="tag-add" onClick={addTag}>+</button>} />
        {form.tags.length > 0 && <div class="tag-chips">{form.tags.map(x => <span key={x} class="tag-chip">{x}<button aria-label="×" onClick={() => set({ tags: form.tags.filter(y => y !== x) })}>×</button></span>)}</div>}
        <div class="pub-gap" />
        <Field label={t('fullPublicationPriceLabel')} value={pub.is_paid && pub.price ? String(pub.price) : ''} placeholder="0" disabled onInput={() => {}} />
        <p class="pub-note">{t('publicationPriceNote')}</p>
        <h3 class="pub-section">{t('publicationType')}</h3>
        {TYPES.map(([k, label]) => row(t(label), pub.publication_type === k, null, pub.publication_type !== k))}
        <h3 class="pub-section">{t('whoCanSubmit')}</h3>
        {SUBMIT.map(([k, label]) => row(t(label), form.submit === k, () => set({ submit: k })))}
        {form.submit === 'invite_only' && <a class="list-entry" href={`#/publication/${encodeURIComponent(id)}/members`}>{t('inviteList')}</a>}
        {form.submit !== 'owner_only' && <a class="list-entry" href={`#/publication/${encodeURIComponent(id)}/blocks`}>{t('submissionBlockList')}</a>}
        <h3 class="pub-section">{t('whoCanManage')}</h3>
        {row(t('submitOnlySelf'), form.manage === 'owner_only', () => set({ manage: 'owner_only' }))}
        {row(t('inviteManagement'), form.manage === 'invite_only', () => set({ manage: 'invite_only' }))}
        {form.manage === 'invite_only' && <a class="list-entry" href={`#/publication/${encodeURIComponent(id)}/members?admins=1`}>{t('managerList')}</a>}
        <div class="pub-toggle"><ToggleTile label={t('allowMemberFolders')} on={form.folders} onChange={v => set({ folders: v })} /></div>
        <div class="pub-actions">
          <button class="pill-btn black" disabled={busy} onClick={update}>{t('update')}</button>
          <button class="pill-btn ghost" disabled={busy} onClick={split}>{t('splitAction')}</button>
          <button class="pill-btn ghost" disabled={busy} onClick={visibility}>{t(delisted ? 'bringOnlineAction' : 'unpublish')}</button>
        </div>
        <p class="pub-note dark">{t('updateExplainer')}</p>
        <p class="pub-note dark">{t('unpublishExplainer')}</p>
        <p class="pub-note dark">{t('splitExplainer')}</p>
      </div>
      {picking && <CloudPicker max={1} onClose={() => setPicking(false)} onPick={urls => { setPicking(false); if (urls[0]) set({ cover: urls[0] }); }} />}
      {ask && <Sheet title={ask.title} onClose={() => setAsk(null)} onConfirm={() => { const run = ask.run; setAsk(null); run(); }}><p class="sheet-text">{ask.text}</p></Sheet>}
    </div>
  );
}
