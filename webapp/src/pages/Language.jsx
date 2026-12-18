import { useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { translationByDefault, setTranslationByDefault } from '../translate.js';
import { ToggleTile } from '../components/Toggle.jsx';

// language_page.dart: display language (the website's saved language, so the
// whole site follows) and whether translations show by default.
const KEY = 'shesay-web-locale';
export default function Language() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (_) {}
  const [translated, setTranslated] = useState(translationByDefault());
  const options = [
    ['system', t('followSystem')], ['en', t('english')], ['es', t('spanish')], ['fr', t('french')], ['it', t('italian')],
    ['zh', t('chinese')], ['de', 'Deutsch'], ['pt', 'Português'], ['ja', '日本語'],
  ];
  const change = value => {
    try { if (value === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, value); } catch (_) {}
    location.reload();
  };
  const choose = value => { setTranslated(value); setTranslationByDefault(value); };
  return (
    <div class="settings-page">
      <h1 class="page-title">{t('language')}</h1>
      <div class="settings-line">
        <strong>{t('languageDesc')}</strong>
        <select class="underline-select" value={saved || 'system'} onChange={e => change(e.currentTarget.value)} aria-label={t('languageDesc')} data-lang={lang}>
          {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </div>
      <div class="settings-group tight">
        <ToggleTile label={t('defaultShowTranslation')} on={translated} onChange={on => on && choose(true)} />
        <ToggleTile label={t('defaultShowOriginal')} on={!translated} onChange={on => on && choose(false)} />
      </div>
    </div>
  );
}
