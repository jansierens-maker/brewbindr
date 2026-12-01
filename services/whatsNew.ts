import type { Release } from '../data/releases';

/**
 * Id of the newest release in data/releases.ts. Kept here, in the main bundle, so the app can
 * tell whether there is news without loading the release notes (a unit test keeps both in step).
 */
export const LATEST_RELEASE_ID = '2026-12-01';

/** True when a signed-in user has not yet seen the newest release */
export const hasUnseenRelease = (lastSeen: string | undefined): boolean =>
  (lastSeen ?? '') < LATEST_RELEASE_ID;

/**
 * Releases to show in the pop-up, newest first: newer than the last one seen, marked for a pop-up,
 * and released after the account was made (a new user gets no old news).
 */
export const releasesToShow = (releases: Release[], lastSeen: string | undefined, accountCreatedAt?: string): Release[] => {
  const createdDay = accountCreatedAt ? accountCreatedAt.slice(0, 10) : '';
  return releases
    .filter(r => r.id > (lastSeen ?? '') && r.popup !== false && r.date > createdDay)
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
};

/** Release date in the reader's language, e.g. "1 December 2026" */
export const formatReleaseDate = (date: string, lang: string): string => {
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  const locale = lang === 'nl' ? 'nl-BE' : lang === 'fr' ? 'fr-BE' : 'en-GB';
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
