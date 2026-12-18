import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { go } from '../router.js';
import { Icon } from '../icons.jsx';
import { FlowList } from './Home.jsx';

// search_results_page.dart: the search box, then matching posts.
export default function SearchPage({ q = '' }) {
  const [text, setText] = useState(q);
  const submit = e => { e.preventDefault(); const v = text.trim(); if (v) go(`/search/${encodeURIComponent(v)}`); };
  return (
    <div class="search-page">
      <form class="search-box" onSubmit={submit}>
        <Icon name="search" size={22} color="#757575" />
        <input autoFocus={!q} value={text} onInput={e => setText(e.currentTarget.value)} placeholder={t('searchHint')} enterKeyHint="search" />
      </form>
      {q && <FlowList key={q} filters={{}} search={q} />}
    </div>
  );
}
