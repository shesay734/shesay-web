import { t, lang } from './i18n.js';
import { dateTime } from './format.js';
import data from './notification-templates.json';

// notification_l10n.dart: system notices are written by the server in
// English and shown in the reader's language from the app's own templates
// (never machine-translated). notification-templates.json is generated from
// the app's file by scripts/notification-templates.py; {1}, {2} … are the
// parts captured from the English text, shown unchanged unless the template
// names a helper below for them. Text that matches no template stays as is.
// l10n: creditsAmountOne creditsAmountOther

const W = data.words;
const code = () => String(lang || 'en').split(/[-_]/)[0];
const word = (words, english) => words[String(english).trim()]?.[code()] ?? english;

const helpers = {
  // "50 credits" / "1 credit" (private.s_coin_short).
  _credits(english) {
    const m = /^(-?[\d.,]+) credits?$/.exec(english.trim());
    if (!m) return english;
    return m[1] === '1' ? t('creditsAmountOne', { amount: m[1] }) : t('creditsAmountOther', { amount: m[1] });
  },
  // What a publish notice names when the content has no title of its own.
  _publishedName(english) {
    const chapter = /^Chapter (\d+)$/.exec(english);
    const out = word(W.published, chapter ? 'Chapter' : english);
    return chapter ? out.replaceAll('{n}', chapter[1]) : out;
  },
  _mute: english => word(W.mute, english),
  // Violation labels of report notices, as the report categories read.
  _violation(english) {
    switch (english.trim()) {
      case 'Advertising': return t('reportCategoryAd');
      case 'Abuse or provocation': return t('reportCategoryAbuse');
      case 'Clickbait': return t('reportCategorySensational');
      case 'Fabricated facts': return t('reportCategoryFabricated');
      case 'Off-platform solicitation': return t('reportCategoryRedirect');
      case 'Contains violating links': return t('reportCategoryLinks');
      case 'Pornographic or gory': return t('reportCategoryGore');
      case 'Child sexual abuse and exploitation': return t('reportCategoryCsae');
      case 'Copyright complaint': return t('reportCategoryCopyright');
      case 'Other': return t('reportCategoryOther');
      case 'Not specified': return t('contentAppealUnspecified');
      default: return english;
    }
  },
  // Item 283: "text", "media", "file" and their lists.
  _reportParts(english) {
    const words = english.split(/, | and /).map(n => word(W.reportParts, n.trim()));
    if (words.length < 2) return words.join('');
    const [comma, and] = { zh: ['、', '和'], ja: ['・', '・'], de: [', ', ' und '], es: [', ', ' y '], fr: [', ', ' et '], it: [', ', ' e '], pt: [', ', ' e '] }[code()] || [', ', ' and '];
    return words.slice(0, -1).join(comma) + and + words[words.length - 1];
  },
  _contentKind: english => word(W.contentKind, english),
  _restriction: english => word(W.restriction, english),
  // "permanent" or the end time.
  _restrictedUntil(english) {
    const value = english.trim();
    if (value === 'permanent') return word(W.permanent, value);
    const until = W.until[code()];
    return until == null ? value : until.replaceAll('{d}', value);
  },
  _thisAuthor: english => (english.trim() === 'this author' ? word(W.thisAuthor, 'this author') : english),
  // "name changed to "x";new subscription price set to $5/mo;…"
  _planChanges(english) {
    const lang = code();
    const out = english.split(';').map(change => {
      const text = change.trim();
      const name = /^name changed to "(.*)"$/.exec(text);
      const price = /^new subscription price set to \$(\S+)\/mo$/.exec(text);
      let template, value = '';
      if (name) { value = name[1]; template = W.planName[lang]; }
      else if (price) { value = price[1]; template = W.planPrice[lang]; }
      else template = W.planFixed[text]?.[lang];
      return template == null ? text : template.replaceAll('{v}', value);
    });
    return out.join(lang === 'zh' ? '；' : lang === 'ja' ? '、' : '; ');
  },
};

const compile = list => list.map(x => ({ re: new RegExp(x.pattern), text: x.text, parts: x.parts }));
const TITLES = compile(data.titles), CONTENTS = compile(data.contents);

function apply(templates, english) {
  const lang = code();
  if (lang === 'en' || !english) return english || '';
  const text = english.trim();
  for (const tpl of templates) {
    const m = tpl.re.exec(text);
    if (!m) continue;
    let out = tpl.text[lang];
    if (out == null) return english;
    for (let i = 1; i < m.length; i++) {
      const part = m[i] ?? '';
      const fn = helpers[tpl.parts[String(i)]];
      out = out.replaceAll(`{${i}}`, fn ? fn(part) : part);
    }
    return out;
  }
  return english;
}

export const noticeTitle = english => apply(TITLES, english);

// The server writes the end of a restriction in UTC; shown in local time.
const localRestrictionEnd = english => String(english || '').replace(
  /(access has been restricted: )(\d{4}-\d\d-\d\d) (\d\d:\d\d)/,
  (_, start, day, time) => start + dateTime(`${day}T${time}Z`),
);
export const noticeContent = english => apply(CONTENTS, localRestrictionEnd(english));
