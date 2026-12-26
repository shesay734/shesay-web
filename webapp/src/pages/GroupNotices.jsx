import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb } from '../sb.js';
import { relativeTime } from '../format.js';
import { toast } from '../ui.js';
import { FabBar } from '../components/FabBar.jsx';
import { ask, form } from '../components/dialogs.jsx';
import { Icon } from '../icons.jsx';
import { announcementHasText } from '../groups.js';

// tea_room_announcement_page.dart: the group's notices, newest first, each
// with its delete button; Publish asks for a title (60) and a body (500),
// both needed.
// l10n: teaRoomNotice noNoticeYet publish publishNotice title bodyLabel fillTitleOrContent create noticePublished publishFailedShort
// Each notice is public or for the group's members only.
// l10n: delete deleteNoticesConfirm noticeDeleted deleteFailed ok noticePublic noticeMembersOnly updateFailed
export default function GroupNotices({ id }) {
  const [rows, setRows] = useState(null);
  const load = async () => {
    const { data, error } = await sb.from('tea_room_announcements').select().eq('room_id', id).order('created_at', { ascending: false });
    if (error) setRows(r => r || []);
    else setRows((data || []).filter(announcementHasText));
  };
  useEffect(() => { load(); }, [id]);

  const publish = async () => {
    let values = ['', '', 'public'];
    for (;;) {
      const input = await form({ title: t('publishNotice'), confirmLabel: t('create'), fields: [
        { label: t('title'), value: values[0], max: 60 },
        { label: t('bodyLabel'), value: values[1], max: 500 },
        { value: values[2], options: [{ value: 'public', label: t('noticePublic') }, { value: 'members', label: t('noticeMembersOnly') }] },
      ] });
      if (!input) return;
      values = input;
      if (input[0] && input[1]) break;
      toast(t('fillTitleOrContent'));
    }
    const { error } = await sb.from('tea_room_announcements').insert({ room_id: id, title: values[0], content: values[1], members_only: values[2] === 'members' });
    if (error) { toast(t('publishFailedShort')); return; }
    toast(t('noticePublished'));
    load();
  };
  const setMembersOnly = async (a, membersOnly) => {
    const { error } = await sb.from('tea_room_announcements').update({ members_only: membersOnly }).eq('id', a.id);
    if (error) toast(t('updateFailed'));
    load();
  };
  const remove = async a => {
    if (!(await ask({ title: t('delete'), message: t('deleteNoticesConfirm'), confirmLabel: t('ok'), danger: true }))) return;
    const { error } = await sb.from('tea_room_announcements').delete().eq('id', a.id);
    if (error) { toast(t('deleteFailed')); return; }
    toast(t('noticeDeleted'));
    load();
  };

  return (
    <div class="group-notices">
      <h1 class="page-title">{t('teaRoomNotice')}</h1>
      {!rows ? <div class="page-loading small"><span class="spinner" /></div>
        : !rows.length ? <p class="empty small">{t('noNoticeYet')}</p>
        : rows.map(a => (
            <div key={a.id} class="group-notice with-delete">
              <div class="group-notice-text">
                {a.title && <strong>{a.title}</strong>}
                <p>{a.content || ''}</p>
                <span class="group-notice-foot">
                  <span class="muted">{relativeTime(a.created_at)}</span>
                  <label class="title-select">
                    <select value={a.members_only ? 'members' : 'public'} onChange={e => setMembersOnly(a, e.currentTarget.value === 'members')}>
                      <option value="public">{t('noticePublic')}</option>
                      <option value="members">{t('noticeMembersOnly')}</option>
                    </select>
                  </label>
                </span>
              </div>
              <button class="icon-btn" aria-label={t('delete')} onClick={() => remove(a)}><Icon name="delete" size={20} color="#9e9e9e" /></button>
            </div>
          ))}
      <FabBar primary={[{ label: t('publish'), onClick: publish }]} />
    </div>
  );
}
