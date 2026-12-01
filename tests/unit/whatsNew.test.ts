import { describe, expect, it } from 'vitest';
import { RELEASES, type Release } from '../../data/releases';
import { LATEST_RELEASE_ID, formatReleaseDate, hasUnseenRelease, releasesToShow } from '../../services/whatsNew';

const rel = (id: string, popup?: boolean): Release => ({ id, date: id.slice(0, 10), popup, items: [] });

describe('whatsNew', () => {
  it('LATEST_RELEASE_ID is the newest release, and the list is newest first', () => {
    const ids = RELEASES.map(r => r.id);
    expect(ids[0]).toBe(LATEST_RELEASE_ID);
    expect([...ids].sort().reverse()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every release item has a title and text in EN, NL and FR', () => {
    for (const r of RELEASES) {
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.id.startsWith(r.date)).toBe(true);
      for (const item of r.items) {
        for (const lang of ['en', 'nl', 'fr'] as const) {
          expect(item.title[lang], `${r.id} ${item.icon} title ${lang}`).toBeTruthy();
          expect(item.body[lang], `${r.id} ${item.icon} body ${lang}`).toBeTruthy();
        }
      }
    }
  });

  it('knows whether the newest release is unseen', () => {
    expect(hasUnseenRelease(undefined)).toBe(true);
    expect(hasUnseenRelease('2000-01-01')).toBe(true);
    expect(hasUnseenRelease(LATEST_RELEASE_ID)).toBe(false);
  });

  it('shows all missed pop-up releases, newest first', () => {
    const list = [rel('2027-02-01'), rel('2027-01-15', false), rel('2027-01-01'), rel('2026-12-01')];
    expect(releasesToShow(list, '2026-12-01').map(r => r.id)).toEqual(['2027-02-01', '2027-01-01']);
    expect(releasesToShow(list, undefined).map(r => r.id)).toEqual(['2027-02-01', '2027-01-01', '2026-12-01']);
    expect(releasesToShow(list, '2027-02-01')).toEqual([]);
    expect(releasesToShow([rel('2027-01-01'), rel('2027-01-01-2')], '2027-01-01').map(r => r.id)).toEqual(['2027-01-01-2']);
  });

  it('gives a new account no old news', () => {
    const list = [rel('2027-02-01'), rel('2027-01-01')];
    expect(releasesToShow(list, undefined, '2027-01-10T08:00:00Z').map(r => r.id)).toEqual(['2027-02-01']);
    expect(releasesToShow(list, undefined, '2027-02-01T08:00:00Z')).toEqual([]);
  });

  it('formats the date in the reader\'s language', () => {
    expect(formatReleaseDate('2026-12-01', 'nl')).toBe('1 december 2026');
    expect(formatReleaseDate('2026-12-01', 'en')).toBe('1 December 2026');
  });
});
