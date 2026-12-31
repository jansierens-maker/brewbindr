import { describe, expect, it } from 'vitest';
import type { LibraryIngredient, Recipe } from '../../types';
import { applyProposal, hasChanges, recipeForAi, stockForAi, type AiChange } from '../../services/recipeChanges';

const library = [
  { id: 'citra', type: 'hop', name: 'Citra', status: 'private', alpha: 12, stock: { amount: 120, unit: 'grams' } },
  { id: 'saaz', type: 'hop', name: 'Saaz', status: 'approved', alpha: 3, stock: { amount: 5, unit: 'grams' } },
  { id: 'empty', type: 'hop', name: 'Magnum', status: 'private', stock: { amount: 0, unit: 'grams' } },
] as LibraryIngredient[];

const recipe = {
  id: 'r1', user_id: 'secret-user', brewery_id: 'secret-brewery', name: 'Mango IPA', type: 'all_grain', author: 'x', notes: 'Old',
  batch_size: { unit: 'liters', value: 20 }, efficiency: { brewhouse: 72 }, boil_time: { unit: 'minutes', value: 60 },
  mash: { name: 'M', steps: [{ name: 'Rest', type: 'infusion', step_temp: 67, step_time: 60 }, { name: 'Out', type: 'temperature', step_temp: 78, step_time: 10 }] },
  ingredients: {
    fermentables: [{ name: 'Pale', type: 'grain', amount: { unit: 'kilograms', value: 4.5 }, libraryId: 'pale', color: { value: 3 } }],
    hops: [
      { name: 'Citra', use: 'boil', amount: { unit: 'grams', value: 15 }, time: { unit: 'minutes', value: 60 }, libraryId: 'citra', alpha_acid: { value: 12 } },
      { name: 'Mosaic', use: 'dry_hop', amount: { unit: 'grams', value: 50 }, time: { unit: 'days', value: 3 }, libraryId: 'mosaic', alpha_acid: { value: 12.5 } },
    ],
    cultures: [{ name: 'US-05', type: 'ale', form: 'dry', attenuation: 78 }],
    miscellaneous: [
      { name: 'Gypsum', type: 'water_agent', use: 'mash', amount: { unit: 'grams', value: 4 } },
      { name: 'Pepper', type: 'spice', use: 'boil', amount: { unit: 'grams', value: 12 }, time: { unit: 'minutes', value: 5 } },
    ],
  },
} as unknown as Recipe;

const apply = (changes: AiChange[], extra = {}) => applyProposal(recipe, { verdict: 'good', explanation: '', changes, ...extra }, library);

describe('applying an AI proposal', () => {
  it('replaces a hop, with the values and link of the library, and leaves the rest alone', () => {
    const { recipe: next, rows } = apply([{ action: 'change', kind: 'hop', index: 1, name: 'Citra', amount: 52, reason: 'Fresh' }]);
    expect(next.ingredients.hops[1]).toEqual({ name: 'Citra', use: 'dry_hop', amount: { unit: 'grams', value: 52 }, time: { unit: 'days', value: 3 }, libraryId: 'citra', alpha_acid: { value: 12 } });
    expect(next.ingredients.hops[0]).toBe(recipe.ingredients.hops[0]);
    expect(next.id).toBe('r1');
    expect(rows).toHaveLength(1);
    expect(recipe.ingredients.hops[1].name).toBe('Mosaic');
  });
  it('an unknown ingredient loses the old link and gets the AI values', () => {
    const hop = apply([{ action: 'change', kind: 'hop', index: 0, name: 'Nelson', alpha_acid: 11 }]).recipe.ingredients.hops[0];
    expect(hop.libraryId).toBeUndefined();
    expect(hop.alpha_acid).toEqual({ value: 11 });
    expect(hop.amount.value).toBe(15);
  });
  it('a full answer with the same values, or the item under a slightly different name, changes nothing', () => {
    const a = apply([{ action: 'change', kind: 'hop', index: 0, name: 'Citra Hops', amount: 15, unit: 'grams', use: 'boil', time: 60, alpha_acid: 14 },
      { action: 'change', kind: 'fermentable', index: 0, name: 'Pale', amount: 4.5, unit: 'kilograms', use: 'none', time: 0 }]);
    expect(hasChanges(a)).toBe(false);
  });
  it('moving a hop to dry hopping counts in days', () => {
    expect(apply([{ action: 'change', kind: 'hop', index: 0, use: 'dry_hop' }]).recipe.ingredients.hops[0].time).toEqual({ unit: 'days', value: 3 });
  });
  it('indexes stay those of the original while removing, and adding goes at the end', () => {
    const { recipe: next, rows } = apply([
      { action: 'remove', kind: 'hop', index: 0 }, { action: 'change', kind: 'hop', index: 1, amount: 60 },
      { action: 'add', kind: 'misc', name: 'Mango', amount: 1000, unit: 'grams', use: 'secondary', time: 5, type: 'flavor' },
    ]);
    expect(next.ingredients.hops.map(h => [h.name, h.amount.value])).toEqual([['Mosaic', 60]]);
    expect(next.ingredients.miscellaneous?.[2]).toMatchObject({ name: 'Mango', type: 'flavor', use: 'secondary', time: { unit: 'days', value: 5 } });
    expect(rows).toHaveLength(3);
  });
  it('leaves out what does not exist, is named twice, changes nothing or is out of range', () => {
    const a = apply([
      { action: 'change', kind: 'hop', index: 9, amount: 1 }, { action: 'remove', kind: 'culture' }, { action: 'add', kind: 'hop' },
      { action: 'change', kind: 'hop', index: 0, amount: 15 }, { action: 'remove', kind: 'hop', index: 0 }, { action: 'change', kind: 'fermentable', index: 0, amount: -3 },
    ], { boil_time: 60, mash_temp: 20, notes: ' Old ' });
    expect(hasChanges(a)).toBe(false);
    expect(a.recipe.ingredients).toEqual(recipe.ingredients);
  });
  it('changes boil time, the main rest and the notes', () => {
    const a = apply([], { boil_time: 75, mash_temp: 65, notes: 'New' });
    expect(a).toMatchObject({ boilTime: { from: 60, to: 75 }, mashTemp: { from: 67, to: 65 }, notesChanged: true });
    expect(a.recipe.mash?.steps.map(s => s.step_temp)).toEqual([65, 78]);
  });
});

describe('what goes to the AI', () => {
  it('has no ids or owners, no water salts, and indexes that fit the recipe', () => {
    const sent = recipeForAi(recipe, { og: 1.06, fg: 1.012, abv: 6, ibu: 50, color: 7 });
    expect(JSON.stringify(sent)).not.toMatch(/secret|libraryId|r1/);
    expect(sent.misc).toEqual([expect.objectContaining({ index: 1, name: 'Pepper' })]);
  });
  it('sends only own stock that is there', () => {
    expect(stockForAi(library)).toMatchObject({ hop: ['Citra (120 grams)'], style: [] });
  });
});
