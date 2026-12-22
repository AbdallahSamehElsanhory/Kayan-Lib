import entries from './translations.json';

export type Lang = 'ar' | 'en';

export interface TranslationEntry {
  key: string;
  ar: string;
  en: string;
  page: string;
  context: string;
  type: string;
  editable: boolean;
  notes: string;
}

export const TRANSLATION_ENTRIES: TranslationEntry[] = entries;

const AR_MAP: Record<string, string> = {};
const EN_MAP: Record<string, string> = {};
for (const e of TRANSLATION_ENTRIES) {
  AR_MAP[e.key] = e.ar;
  EN_MAP[e.key] = e.en;
}

export const DICT: Record<Lang, Record<string, string>> = {
  ar: AR_MAP,
  en: EN_MAP,
};

const LANG_KEY = 'kayan_lib_lang';

export function getStoredLang(): Lang {
  if (typeof window === 'undefined') return 'ar';
  return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ar';
}

export function setStoredLang(lang: Lang): Lang {
  if (typeof window !== 'undefined') {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  }
  return lang;
}

export function translate(lang: Lang, key: string): string {
  return DICT[lang]?.[key] ?? DICT.ar[key] ?? key;
}

export function errorText(lang: Lang, code: string): string {
  const k = `err_${code}`;
  if (DICT[lang]?.[k]) return DICT[lang][k];
  return `${translate(lang, 'err_GENERIC')} (${code})`;
}
