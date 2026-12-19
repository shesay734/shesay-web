import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { go } from '../router.js';
import { Icon } from '../icons.jsx';
import { FlowList } from './Home.jsx';
import { FabBar } from '../components/FabBar.jsx';

// search_results_page.dart: matching posts, with the app's FAB (Search) as
// the bottom bar. Before the first search the box waits at the top.
export default function SearchPage({ q = '' }) {
  const [text, setText] = useState(q);
  const submit = e => { e.preventDefault(); const v = text.trim(); if (v) go(`/search/${encodeURIComponent(v)}`); };
  return (
    <div class="search-page">
      {!q && (
        <form class="search-box" onSubmit={submit}>
          <Icon name="search" size={22} color="#757575" />
          <input autoFocus value={text} onInput={e => setText(e.currentTarget.value)} placeholder={t('searchHint')} enterKeyHint="search" />
        </form>
      )}
      {q && <FlowList key={q} filters={{}} search={q} />}
      {q && <FabBar primary={[{ label: t('search'), query: q, search: v => v && go(`/search/${encodeURIComponent(v)}`) }]} />}
    </div>
  );
}
