import { useEffect, useState } from 'preact/hooks';
import { t, lang } from '../i18n.js';
import { Icon } from '../icons.jsx';
import { TranslatedBody } from '../components/Translated.jsx';
import { loadAboutText, markAboutSeen } from '../aboutSeen.js';

// about_us_page.dart: the About Us text from SheAdmin (with Original /
// Translation), Help & Feedback, then the current terms. The terms and Help
// & Feedback are the website's own pages, as the app opens them.
const KEYS = ['user_agreement', 'privacy_policy', 'cookie_policy', 'dmca_notice', 'author_terms', 'child_safety', 'data_deletion'];
const LANGS = ['en', 'zh', 'es', 'fr', 'it', 'de', 'ja', 'pt'];
const docLang = () => (LANGS.includes(lang) ? lang : 'en');

async function loadDocuments() {
  const res = await fetch(`/legal/index.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`legal index ${res.status}`);
  const catalog = (await res.json()).documents || {};
  const code = docLang();
  return KEYS.filter(k => catalog[k]).map(k => {
    const entry = catalog[k];
    const version = (entry.versions || []).find(v => v.version === entry.current) || {};
    const titles = version.titles || {};
    return { key: k, title: titles[code] || titles.en || k, href: `/${entry.page || 'legal.html'}?lang=${code}` };
  });
}

const Plain = ({ content }) => <p class="about-text">{content}</p>;

export default function About() {
  const [text, setText] = useState(null);
  const [docs, setDocs] = useState(null);
  const [docsFailed, setDocsFailed] = useState(false);
  const loadDocs = () => { setDocsFailed(false); setDocs(null); loadDocuments().then(setDocs).catch(() => setDocsFailed(true)); };
  useEffect(() => {
    loadAboutText().then(v => { setText(v); markAboutSeen(v); }).catch(() => setText(''));
    loadDocs();
  }, []);
  return (
    <div class="settings-page about-page">
      <h1 class="page-title">{t('about')}</h1>
      <div class="about-body">
        {text !== null && (text ? <TranslatedBody content={text} Body={Plain} /> : <Plain content={t('aboutDefaultText')} />)}
        <a class="about-card" href="/help-feedback.html"><Icon name="help" size={24} color="#8a3fd1" /><span>{t('helpAndFeedback')}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
        {docsFailed ? (
          <div class="about-terms-failed">{t('legalLoadError')}<button class="link" onClick={loadDocs}>{t('retryAction')}</button></div>
        ) : !docs ? <div class="page-loading"><span class="spinner" /></div> : (
          <>
            <h2 class="about-terms-title">{t('legalYourAgreements')}</h2>
            {docs.map(d => (
              <a key={d.key} class="about-card" href={d.href}><Icon name="description" size={24} color="#8a3fd1" /><span>{d.title}</span><Icon name="chevronRight" size={20} color="#9e9e9e" /></a>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
