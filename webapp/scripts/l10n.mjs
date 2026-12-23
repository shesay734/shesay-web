// Copies the app's own wording (She/lib/l10n/app_*.arb) for the keys the web
// app uses: src/l10n/<lang>.json, one small file per language, loaded on use.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const arbDir = join(root, '..', '..', 'She', 'lib', 'l10n');
const used = new Set();
const maybe = new Set();
const walk = dir => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'l10n') walk(path); continue; }
    if (!/\.(jsx?|mjs)$/.test(entry.name)) continue;
    const text = readFileSync(path, 'utf8');
    for (const m of text.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    // Keys chosen inside the call (t(on ? 'a' : 'b')): every quoted word in it.
    for (const m of text.matchAll(/\bt\(([^()]*\?[^()]*)\)/g)) for (const k of m[1].matchAll(/'([A-Za-z0-9_]+)'/g)) maybe.add(k[1]);
    // Keys used through a variable are listed in a "// l10n: a b c" line.
    for (const m of text.matchAll(/\/\/ l10n: ([\w ]+)/g)) m[1].trim().split(/\s+/).forEach(k => used.add(k));
  }
};
walk(join(root, 'src'));
const en = JSON.parse(readFileSync(join(arbDir, 'app_en.arb'), 'utf8'));
// Sentences only the website has (not in the app): taken from the website's
// own translations (i18n-src), by their English text.
const WEB = {
  webPaidContentNotice: 'Subscription content cannot be viewed on the web right now.',
  webDownloadApp: 'Download App',
};
const siteDir = join(root, '..', 'i18n-src');
const siteEn = JSON.parse(readFileSync(join(siteDir, 'en.json'), 'utf8'));
const siteText = (code, sentence) => {
  const i = siteEn.indexOf(sentence);
  if (i < 0) throw new Error(`Not in i18n-src/en.json: ${sentence}`);
  try { return JSON.parse(readFileSync(join(siteDir, `${code}.json`), 'utf8'))[i] || sentence; } catch (_) { return sentence; }
};
for (const k of maybe) if (k in en) used.add(k);
const missing = [...used].filter(k => !(k in en) && !(k in WEB));
if (missing.length) { console.error('Not in app_en.arb:', missing.join(', ')); process.exit(1); }
for (const file of readdirSync(arbDir).filter(f => /^app_[a-z]+\.arb$/.test(f))) {
  const lang = file.slice(4, -4);
  const arb = JSON.parse(readFileSync(join(arbDir, file), 'utf8'));
  const out = {};
  for (const key of [...used].sort()) out[key] = key in WEB ? siteText(lang, WEB[key]) : arb[key] ?? en[key];
  writeFileSync(join(root, 'src', 'l10n', `${lang}.json`), JSON.stringify(out));
}
console.log(`l10n: ${used.size} keys`);
