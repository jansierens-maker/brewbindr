import { describe, expect, it } from 'vitest';
import type { LibraryIngredient } from '../../types';
import {
  SECTION_TYPES, completeIn, mergeSubmission, groupField, groupValues, libraryItemMatches, mashMinutes, missingTranslation,
  sectionOf, sortLibraryItems, valueField,
} from '../../services/libraryTypes';

const item = (name: string, type: string, extra: Partial<LibraryIngredient> = {}): LibraryIngredient =>
  ({ id: `${type}-${name}`, name, type, status: 'approved', ...extra });

describe('public library types', () => {
  it('puts every kind of item on exactly one screen', () => {
    const all = Object.values(SECTION_TYPES).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(sectionOf('hop')).toBe('ingredients');
    expect(sectionOf('style')).toBe('style');
    expect(sectionOf('water')).toBe('water');
  });

  it('has a number to filter and sort on for each type', () => {
    expect(valueField('fermentable')?.get(item('Pils', 'fermentable', { color: 2 }))).toBe(2);
    expect(valueField('style')?.get(item('IPA', 'style', { abv_min: 5.5, abv_max: 7.5 }))).toBe(6.5);
    expect(valueField('mash_profile')?.get(item('Step', 'mash_profile', { steps: [
      { name: 'a', type: 'infusion', step_temp: 52, step_time: 15 },
      { name: 'b', type: 'infusion', temperature: 66, duration: 60 },
    ] }))).toBe(75);
    expect(valueField('water')?.get(item('Burton', 'water', { sulfate: 600, chloride: 30 }))).toBe(20);
    expect(valueField('water')?.get(item('RO', 'water', {}))).toBeUndefined();
  });

  it('counts both spellings of mash step times', () => {
    expect(mashMinutes({ steps: [{ name: 'a', type: 'infusion', step_time: 10 }, { name: 'b', type: 'infusion', duration: 50 }] })).toBe(60);
  });

  it('lists the choices that occur, for the group filter', () => {
    const hops = [item('Saaz', 'hop', { form: 'pellet' }), item('Hallertau', 'hop', { form: 'leaf' }), item('Tettnang', 'hop', { form: 'pellet' })];
    expect(groupValues(hops, groupField('hop')!)).toEqual(['leaf', 'pellet']);
    // Water without a kind is base water
    expect(groupField('water')!.get(item('Tap', 'water'))).toBe('base');
  });

  it('matches every word of the search, ignoring case and accents, also in other names', () => {
    const saaz = item('Saaz', 'hop', { name_kind: 'product', aliases: ['Žatec'] });
    expect(libraryItemMatches(saaz, 'zatec', {})).toBe(true);
    expect(libraryItemMatches(saaz, 'saaz zatec', {})).toBe(true);
    expect(libraryItemMatches(saaz, 'saaz hallertau', {})).toBe(false);
  });

  it('filters on the range, the group and missing translations', () => {
    const malt = item('Munich', 'fermentable', { color: 9 });
    expect(libraryItemMatches(malt, '', { min: 5, max: 10 })).toBe(true);
    expect(libraryItemMatches(malt, '', { min: 10 })).toBe(false);
    expect(libraryItemMatches(item('Saaz', 'hop', { form: 'pellet' }), '', { group: 'leaf' })).toBe(false);
    expect(libraryItemMatches(malt, '', { untranslated: true })).toBe(true);
  });

  it('knows per language whether names and descriptions are translated', () => {
    const coriander = item('Coriander', 'misc', { names: { nl: 'Koriander', en: 'Coriander' }, use_for: 'Witbier', i18n: { nl: { use_for: 'Witbier' } } });
    expect(completeIn(coriander, 'nl')).toBe(true);
    expect(completeIn(coriander, 'en')).toBe(false); // use_for not in English
    expect(completeIn(coriander, 'fr')).toBe(false);
    // A product name needs no translation
    expect(missingTranslation(item('Saaz', 'hop', { name_kind: 'product' }))).toBe(false);
  });

  it('sorts by name in the reader\'s language, or by the value with empty values last', () => {
    const items = [item('Munich', 'fermentable', { color: 9 }), item('Carafa', 'fermentable', {}), item('Pilsner', 'fermentable', { color: 2, names: { nl: 'Ä Pils' } })];
    expect(sortLibraryItems(items, 'name', 'nl').map(i => i.name)).toEqual(['Pilsner', 'Carafa', 'Munich']);
    expect(sortLibraryItems(items, 'value_desc', 'en').map(i => i.name)).toEqual(['Munich', 'Pilsner', 'Carafa']);
    expect(sortLibraryItems(items, 'value_asc', 'en').map(i => i.name)).toEqual(['Pilsner', 'Munich', 'Carafa']);
  });

  it('merges a submission into a public item: own values kept, gaps filled, names become aliases', () => {
    const pub = item('Saaz', 'hop', { id: 'p', user_id: 'admin', alpha: 3.5, aliases: ['Zatec'], i18n: { nl: { notes: 'Edel' } } });
    const sub = item('Saaz (CZ)', 'hop', { id: 's', user_id: 'brewery', status: 'submitted', alpha: 3.8, form: 'pellet', names: { nl: 'Saaz' }, aliases: ['Žatecký'], i18n: { nl: { notes: 'Anders' }, fr: { notes: 'Noble' } } });
    const merged = mergeSubmission(pub, sub);
    expect(merged.id).toBe('p');
    expect(merged.user_id).toBe('admin');
    expect(merged.status).toBe('approved');
    expect(merged.name).toBe('Saaz');
    expect(merged.alpha).toBe(3.5);
    expect(merged.form).toBe('pellet');
    expect(merged.aliases).toEqual(['Zatec', 'Saaz (CZ)', 'Žatecký']);
    expect(merged.i18n).toEqual({ nl: { notes: 'Edel' }, fr: { notes: 'Noble' } });
  });
});
