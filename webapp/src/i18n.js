// The app's wording (copied from its .arb files by scripts/l10n.mjs). Only
// the reader's language is downloaded.
const files = import.meta.glob('./l10n/*.json');
const KEY = 'shesay-web-locale';
let strings = {};
export let lang = 'en';

export async function loadLanguage() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (_) {}
  const requested = new URLSearchParams(location.search).get('lang');
  const has = code => `./l10n/${code}.json` in files;
  const wanted = [requested, saved, (navigator.language || 'en').split('-')[0]].find(c => c && has(c)) || 'en';
  lang = wanted;
  strings = (await files[`./l10n/${wanted}.json`]()).default;
  document.documentElement.lang = wanted;
}

// Placeholders {name} and ICU plurals {count, plural, =1{…} other{…}}.
function format(message, args) {
  let out = '';
  for (let i = 0; i < message.length; i++) {
    const ch = message[i];
    if (ch !== '{') { out += ch; continue; }
    let depth = 1, j = i + 1;
    while (j < message.length && depth) { if (message[j] === '{') depth++; else if (message[j] === '}') depth--; j++; }
    const inner = message.slice(i + 1, j - 1);
    const m = /^\s*(\w+)\s*,\s*plural\s*,(.*)$/s.exec(inner);
    if (m) {
      const n = Number(args[m[1]]);
      const cases = {};
      const re = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/g;
      let rest = m[2], k;
      while ((k = re.exec(rest))) {
        let d = 1, e = re.lastIndex;
        while (e < rest.length && d) { if (rest[e] === '{') d++; else if (rest[e] === '}') d--; e++; }
        cases[k[1]] = rest.slice(re.lastIndex, e - 1);
        re.lastIndex = e;
      }
      const rule = new Intl.PluralRules(lang).select(n);
      const chosen = cases[`=${n}`] ?? cases[rule] ?? cases.other ?? '';
      out += format(chosen.replace(/#/g, String(n)), args);
    } else {
      out += args[inner.trim()] ?? '';
    }
    i = j - 1;
  }
  return out;
}

export const t = (key, args = {}) => format(strings[key] ?? key, args);
