import { describe, expect, it } from 'vitest';
import { daysUntil, diffPhotos, estimateSummary, fitWithin, formatBytes, ingredientExpiry, photoErrorKey, photoPath, todayIso } from '../../services/photos';
import { parseColourEstimate, validateColourRequest } from '../../api/_lib/photoColour';
import { Photo } from '../../types';

const photo = (id: string, ai: Photo['ai'] = null): Photo => ({
  id, brewery_id: 'b', kind: 'tasting', target_type: 'tasting_note', target_id: 'n', mime: 'image/webp', bytes: 1, thumb_bytes: 1, ai,
});

describe('fitWithin', () => {
  it('shrinks the long side to the maximum, keeping the ratio', () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 400)).toEqual({ width: 300, height: 400 });
  });
  it('never enlarges a small photo', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

describe('photoPath', () => {
  it('matches public.photo_path in the database', () => {
    const p = { brewery_id: 'b1', kind: 'tasting' as const, id: 'p1', mime: 'image/webp' as const };
    expect(photoPath(p)).toBe('b1/tasting/p1.webp');
    expect(photoPath(p, true)).toBe('b1/tasting/p1_thumb.webp');
    expect(photoPath({ ...p, mime: 'image/jpeg' }, true)).toBe('b1/tasting/p1_thumb.jpg');
  });
});

describe('photoErrorKey', () => {
  it('recognises the limits raised by the database', () => {
    expect(photoErrorKey('photo_limit_reached')).toBe('photo_limit_reached');
    expect(photoErrorKey('ERROR: photo_item_limit')).toBe('photo_item_limit');
    expect(photoErrorKey('network down')).toBe('photo_upload_failed');
    expect(photoErrorKey(undefined)).toBe('photo_upload_failed');
  });
});

describe('formatBytes', () => {
  it('uses kB below a megabyte and MB above', () => {
    expect(formatBytes(214 * 1024, 'nl')).toBe('214 kB');
    expect(formatBytes(Math.round(11.8 * 1024 * 1024), 'nl')).toBe('11,8 MB');
    expect(formatBytes(Math.round(11.8 * 1024 * 1024), 'en')).toBe('11.8 MB');
  });
});

describe('diffPhotos', () => {
  it('finds added, removed and re-estimated photos', () => {
    const a = photo('a'), b = photo('b'), c = photo('c', { ebc: 10, clarity: 'clear', head_colour: 'white', head_texture: 'fine', confidence: 'high' });
    const est = { ebc: 14, clarity: 'hazy' as const, head_colour: 'off_white' as const, head_texture: 'fine' as const, confidence: 'medium' as const };
    const changes = diffPhotos([a, b, c], [
      { photo: a, ai: null },
      { photo: c, ai: c.ai },
      { prepared: 'new', ai: est },
    ]);
    expect(changes.remove).toEqual(['b']);
    expect(changes.add).toEqual([{ prepared: 'new', ai: est }]);
    expect(changes.update).toEqual([]);
    expect(diffPhotos([a], [{ photo: a, ai: est }]).update).toEqual([{ id: 'a', ai: est }]);
  });

  it('finds changed lot numbers and best-before dates, and ignores blank ones', () => {
    const a = { ...photo('a'), lot: 'L1', best_before: '2027-03-31' };
    expect(diffPhotos([a], [{ photo: a, lot: ' L1 ', best_before: '2027-03-31' }]).update).toEqual([]);
    expect(diffPhotos([a], [{ photo: a, lot: 'L2', best_before: '' }]).update).toEqual([{ id: 'a', lot: 'L2', best_before: null }]);
    expect(diffPhotos([], [{ prepared: 'new', lot: ' ', best_before: '2027-01-01' }]).add).toEqual([{ prepared: 'new', best_before: '2027-01-01' }]);
  });
});

describe('ingredientExpiry', () => {
  const today = '2026-12-01';
  it('counts whole days, also across months', () => {
    expect(daysUntil('2026-12-31', today)).toBe(30);
    expect(daysUntil('2026-11-30', today)).toBe(-1);
    expect(todayIso(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
  it('takes the package that expires first and warns within the period', () => {
    const m = ingredientExpiry([
      { target_id: 'h1', best_before: '2027-06-01' },
      { target_id: 'h1', best_before: '2026-12-20' },
      { target_id: 'f1', best_before: '2026-11-30' },
      { target_id: 'c1', best_before: '2027-02-01' },
      { target_id: 'm1', best_before: null },
    ], today, 30);
    expect(m.get('h1')).toEqual({ bestBefore: '2026-12-20', days: 19, state: 'soon' });
    expect(m.get('f1')?.state).toBe('expired');
    expect(m.get('c1')?.state).toBeNull();
    expect(m.has('m1')).toBe(false);
  });
  it('warns only on the day itself with a period of 0', () => {
    expect(ingredientExpiry([{ target_id: 'x', best_before: today }], today, 0).get('x')?.state).toBe('soon');
    expect(ingredientExpiry([{ target_id: 'x', best_before: '2026-12-02' }], today, 0).get('x')?.state).toBeNull();
  });
});

describe('estimateSummary', () => {
  const t = (k: string) => ({ colour_estimated: 'Kleur (geschat)', clarity_slightly_hazy: 'licht troebel', head_label: 'schuim',
    head_texture_fine: 'fijn', head_colour_off_white: 'gebroken wit', head_none: 'geen schuim' } as Record<string, string>)[k] || k;
  it('makes one line for the note', () => {
    expect(estimateSummary({ ebc: 14, clarity: 'slightly_hazy', head_colour: 'off_white', head_texture: 'fine', confidence: 'medium' }, '14 EBC', t))
      .toBe('Kleur (geschat): 14 EBC · licht troebel · schuim: fijn, gebroken wit');
    expect(estimateSummary({ ebc: 14, clarity: 'slightly_hazy', head_colour: 'none', head_texture: 'none', confidence: 'low' }, '14 EBC', t))
      .toBe('Kleur (geschat): 14 EBC · licht troebel · geen schuim');
  });
});

describe('colour estimate API', () => {
  it('accepts a small WebP or JPEG only', () => {
    expect(validateColourRequest({ image: 'QUJD', mime: 'image/webp' })).toBeNull();
    expect(validateColourRequest({ image: 'QUJD', mime: 'image/png' })).toMatch(/WebP/);
    expect(validateColourRequest({ image: 'x'.repeat(900000), mime: 'image/jpeg' })).toMatch(/Invalid photo/);
    expect(validateColourRequest({ image: 'not base64!', mime: 'image/jpeg' })).toMatch(/Invalid photo/);
    expect(validateColourRequest({ image: 'QUJD', mime: 'image/jpeg', target_ebc: -1 })).toMatch(/colour/);
    expect(validateColourRequest({ image: 'QUJD', mime: 'image/jpeg', style: 'x'.repeat(81) })).toMatch(/style/);
  });
  it('cleans up the answer', () => {
    expect(parseColourEstimate('{"ebc":13.6,"clarity":"hazy","head_colour":"tan","head_texture":"creamy","confidence":"high"}'))
      .toEqual({ ebc: 14, clarity: 'hazy', head_colour: 'tan', head_texture: 'creamy', confidence: 'high' });
    expect(parseColourEstimate('{"ebc":20,"clarity":"weird"}'))
      .toEqual({ ebc: 20, clarity: 'clear', head_colour: 'none', head_texture: 'none', confidence: 'low' });
    expect(parseColourEstimate('{"ebc":0}')).toBeNull();
    expect(parseColourEstimate('not json')).toBeNull();
  });
});
