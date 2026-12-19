import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';

// The app's FAB menu (ResponsiveFabBackControls + AppFab*Menu) as a docked
// bottom bar, Back left out: one row of text actions, the app's upper layer
// (`upper`) first, then its primary menu (`primary`), each in the app's
// order. No capsules (user, 2026-12-18). An action is { label, onClick | href,
// disabled, ext }: ext marks the temporary actions that replace "Manage"
// while selecting (bold purple, as in the app). { label, search(query),
// query } is the app's Search: the search box takes the bar's place
// (content_search_sheet.dart), Enter searches, Cancel or Esc closes it.
// Falsy entries are skipped.
export function FabBar({ upper = [], primary = [] }) {
  const [search, setSearch] = useState(null); // the Search action while open
  const [text, setText] = useState('');
  const all = [...upper, ...primary].filter(Boolean);
  if (search) {
    const close = () => setSearch(null);
    return (
      <div class="page-bar fab-bar">
        <form class="fab-row fab-search" onSubmit={e => { e.preventDefault(); close(); search.search(text.trim()); }}>
          <label class="fab-search-box">
            <Icon name="search" size={18} color="#757575" />
            <input autoFocus value={text} placeholder={t('searchHint')} enterKeyHint="search"
              onInput={e => setText(e.currentTarget.value)} onKeyDown={e => { if (e.key === 'Escape') close(); }} />
          </label>
          <button type="button" class="fab-text fab-search-close" onClick={close}>{t('cancel')}</button>
        </form>
      </div>
    );
  }
  if (!all.length) return null;
  const item = (a, cls) => (a.href && !a.disabled
    ? <a key={a.label} class={`${cls}${a.ext ? ' ext' : ''}`} href={a.href}>{a.label}</a>
    : <button key={a.label} type="button" class={`${cls}${a.ext ? ' ext' : ''}`} disabled={a.disabled}
        onClick={a.search ? () => { setText(a.query || ''); setSearch(a); } : a.onClick}>{a.label}</button>);
  return (
    <div class="page-bar fab-bar">
      <div class="fab-primary">{all.map(a => item(a, 'fab-text'))}</div>
    </div>
  );
}
