import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { sb, uid } from '../sb.js';
import { go } from '../router.js';
import { Avatar } from '../components/Avatar.jsx';
import { toast } from '../ui.js';

// following_list_page.dart: authors you follow, with Follow / Unfollow, and
// "View block list" beside the title.
export default function Following() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    sb.from('follows').select('author_id, profiles!follows_author_id_fkey(nickname, avatar_url, bio, role)')
      .eq('follower_id', uid()).order('created_at', { ascending: false })
      .then(({ data, error }) => { setFailed(!!error); setRows((data || []).map(r => ({ ...r, on: true }))); });
  }, []);
  const toggle = async r => {
    const q = sb.from('follows');
    const { error } = r.on
      ? await q.delete().eq('follower_id', uid()).eq('author_id', r.author_id)
      : await q.insert({ follower_id: uid(), author_id: r.author_id });
    if (error && error.code !== '23505') { toast(t('opFailed')); return; }
    setRows(list => list.map(x => (x.author_id === r.author_id ? { ...x, on: !r.on } : x)));
  };
  return (
    <div>
      <div class="page-title-row">
        <h1 class="page-title">{t('followedAuthors')}</h1>
        <a class="title-link" href="#/following/blocked">{t('viewBlockList')}</a>
      </div>
      {!rows && <div class="page-loading"><span class="spinner" /></div>}
      {rows && !rows.length && <p class="empty">{failed ? t('loadFailed') : t('noFollowedAuthors')}</p>}
      {rows && rows.map(r => (
        <div key={r.author_id} class="person-row">
          <Avatar url={r.profiles?.avatar_url} size={42} onClick={() => go(`/user/${r.author_id}`)} />
          <div class="person-main" onClick={() => go(`/user/${r.author_id}`)}>
            <strong>{r.profiles?.nickname || t('user')}</strong>
            {r.profiles?.bio && <span>{r.profiles.bio}</span>}
          </div>
          <button class={`follow-btn${r.on ? ' on' : ''}`} onClick={() => toggle(r)}>{r.on ? t('unfollowShort') : t('follow')}</button>
        </div>
      ))}
    </div>
  );
}
