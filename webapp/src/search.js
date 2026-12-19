// content_sources.dart matchesContentSearch: every word of the query must
// appear in the row's text fields (case ignored).
const KEYS = ['_search_text', 'source_publication_title', 'publication_id', 'title', 'summary', 'content', 'body', 'description', 'caption', 'file_name', 'publication_title'];
function* text(value) {
  if (!value || typeof value !== 'object') return;
  for (const k of KEYS) if (typeof value[k] === 'string') yield value[k];
  for (const k of ['content_detail', 'publication', 'post']) yield* text(value[k]);
}
export function matchesContentSearch(row, query, related = []) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const hay = [...text(row), ...related.flatMap(r => [...text(r)])].join(' ').toLowerCase();
  return q.split(/\s+/).every(w => hay.includes(w));
}
