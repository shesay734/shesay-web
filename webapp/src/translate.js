import { sb } from './sb.js';
import { lang } from './i18n.js';
import STOP from './stopwords.json';

// translation_service.dart, the parts the web uses: guess a text's language
// without the translator, and translate on demand (translate-text).
export const DISPLAY_KEY = 'display_translation_by_default';
export const translationByDefault = () => { try { return localStorage.getItem(DISPLAY_KEY) !== 'false'; } catch (_) { return true; } };
export const setTranslationByDefault = on => { try { localStorage.setItem(DISPLAY_KEY, String(on)); } catch (_) {} };

const wording = text => text
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
  .replace(/\[🔗[^\]]*\]\([^)]+\)/g, ' ')
  .replace(/\]\([^)]+\)/g, ' ')
  .replace(/https?:\/\/\S+/g, ' ')
  .replace(/@\S+/g, ' ')
  .replace(/`[^`]*`/g, ' ')
  .replace(/[^\s一-鿿぀-ヿ가-힯]*[\\/_][^\s一-鿿぀-ヿ가-힯]*/g, ' ');

const sets = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v)]));

export function guessLanguage(text) {
  const cleaned = wording(text || '');
  const count = re => (cleaned.match(re) || []).length;
  const kana = count(/[぀-ヿ]/g), han = count(/[一-鿿]/g), hangul = count(/[가-힯]/g);
  const words = (cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ']+/g) || []).map(w => w.toLowerCase());
  if (kana > 0) return 'ja';
  if (hangul > 0 && hangul >= han) return 'ko';
  if (han > 0 && han >= words.length) return 'zh';
  if (!words.length) return han > 0 ? 'zh' : null;
  const scores = Object.fromEntries(Object.entries(sets).map(([k, set]) => [k, words.filter(w => set.has(w)).length]));
  const joined = cleaned.toLowerCase();
  [['es', /[ñ¿¡]/], ['fr', /[çèêëœ]/], ['de', /[äöüß]/], ['pt', /[ãõ]/], ['it', /[ìò]/]].forEach(([k, re]) => { if (re.test(joined)) scores[k]++; });
  const best = Object.entries(scores).reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] > 0 ? best[0] : 'en';
}

export const needsTranslation = text => { const g = guessLanguage(text); return g !== null && g !== lang; };

const memory = new Map();
export async function translate(text) {
  const key = `${lang}\u0000${text}`;
  if (memory.has(key)) return memory.get(key);
  const request = sb.functions.invoke('translate-text', { body: { text, target_code: lang } }).then(({ data, error }) => {
    if (error || typeof data?.text !== 'string') throw error || new Error('translation failed');
    return data.text;
  });
  memory.set(key, request);
  request.catch(() => memory.delete(key));
  return request;
}
