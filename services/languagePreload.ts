import { Language, loadTranslations } from './i18n';

const KEY = 'brewbindr_language';

const isLanguage = (v: unknown): v is Language => v === 'en' || v === 'nl' || v === 'fr';

/** The language to fetch before the first render: the last one used here, else the browser's. */
export const likelyLanguage = (): Language => {
  try {
    const stored = localStorage.getItem(KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // Storage blocked: fall back to the browser language
  }
  const browser = typeof navigator !== 'undefined' ? navigator.language.split('-')[0] : 'en';
  return isLanguage(browser) ? browser : 'en';
};

/** Remembers the language in use, so the next start fetches it straight away. */
export const rememberLanguage = (lang: Language): void => {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // Not essential
  }
};

/** Starts fetching the likely language early; the import is cached for when the app asks for it. */
export const preloadLanguage = (): void => {
  const lang = likelyLanguage();
  if (lang !== 'en') loadTranslations(lang).catch(() => { /* the app retries and logs */ });
};
