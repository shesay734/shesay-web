// Posts already on screen (feed, profile): the post page opens with them at
// once and refreshes, as the app passes the list's post to its detail page.
export const openedPosts = new Map();

// viewed_posts.dart: which posts this browser has opened (id → the post's
// follow-up time at that visit, or the visit time). A list shows the black
// "viewed" eye for them; a newer follow-up makes a post unread again.
const MARKS = 'viewed_post_marks';
let marks = null;
function loadMarks() {
  if (marks) return marks;
  try { marks = JSON.parse(localStorage.getItem(MARKS) || 'null'); } catch (_) { marks = null; }
  if (!marks || typeof marks !== 'object') {
    marks = {};
    try { for (const id of JSON.parse(localStorage.getItem('viewed_posts') || '[]')) marks[id] = '1970-01-01T00:00:00.000Z'; } catch (_) {}
    saveMarks();
  }
  return marks;
}
function saveMarks() {
  const ids = Object.keys(marks);
  if (ids.length > 3000) for (const id of ids.slice(0, ids.length - 3000)) delete marks[id];
  try { localStorage.setItem(MARKS, JSON.stringify(marks)); } catch (_) {}
}
const time = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.getTime() : null; };
export function isViewed(post) {
  const mark = post?.id != null ? loadMarks()[String(post.id)] : null;
  if (mark == null) return false;
  const followUp = time(post.last_follow_up_at);
  if (followUp == null) return true;
  const seen = time(mark);
  return seen != null && followUp <= seen;
}
// "Updated since your last visit!": a post opened here before has a newer
// follow-up or published modification. Never on the reader's own posts.
const MODIFIED = 'viewed_post_modifications';
const modifiedMarks = () => { try { return JSON.parse(localStorage.getItem(MODIFIED) || '{}') || {}; } catch (_) { return {}; } };
export function updatedSinceVisit(post, uid) {
  if (post?.id == null || !(String(post.id) in loadMarks()) || (uid && post.author_id === uid)) return false;
  if (!isViewed(post)) return true;
  const modified = time(post.last_modified_at);
  const seen = modified == null ? null : time(modifiedMarks()[String(post.id)]);
  return seen != null && modified > seen;
}
function noteModification(post) {
  const all = modifiedMarks();
  delete all[String(post.id)];
  all[String(post.id)] = 'last_modified_at' in post ? post.last_modified_at || '1970-01-01T00:00:00.000Z' : new Date().toISOString();
  const ids = Object.keys(all);
  for (const id of ids.slice(0, Math.max(0, ids.length - 3000))) delete all[id];
  try { localStorage.setItem(MODIFIED, JSON.stringify(all)); } catch (_) {}
}
// True when this visit counts as a view (the first one, or the first after
// a newer follow-up).
export function recordVisit(post) {
  if (post?.id == null) return false;
  noteModification(post);
  if (isViewed(post)) return false;
  const followUp = 'last_follow_up_at' in post ? (post.last_follow_up_at || '1970-01-01T00:00:00.000Z') : new Date().toISOString();
  loadMarks()[String(post.id)] = new Date(time(followUp) ?? 0).toISOString();
  saveMarks();
  return true;
}

// A post's counts changed on its page (view, like, bookmark): the lists
// still mounted behind it show the same numbers, as the app refreshes the
// rows when the reader comes back.
const listeners = new Set();
export const onPostPatch = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export function patchPost(id, patch) {
  const known = openedPosts.get(String(id)) || openedPosts.get(id);
  if (known) Object.assign(known, patch);
  for (const fn of listeners) fn(String(id), patch);
}
