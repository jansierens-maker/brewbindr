import { describe, expect, it } from 'vitest';
import type { LibraryIngredient } from '../../types';
import { libraryToJson, parseLibraryJson, planLibraryImport } from '../../services/libraryTransfer';

const pub = (id: string, name: string, type: string, extra: Partial<LibraryIngredient> = {}): LibraryIngredient =>
  ({ id, name, type, status: 'approved', user_id: 'owner', ...extra });

describe('public library export and import', () => {
  it('exports items with their translations but without owner, status or stock', () => {
    const file = JSON.parse(libraryToJson([pub('h1', 'Saaz', 'hop', { names: { nl: 'Saaz' }, aliases: ['Zatec'], stock: { amount: 5, unit: 'g' } as LibraryIngredient['stock'], review: { outcome: 'rejected', at: 'x' } })]));
    expect(file.format).toBe('brewbindr-library');
    expect(file.items).toEqual([{ id: 'h1', name: 'Saaz', type: 'hop', names: { nl: 'Saaz' }, aliases: ['Zatec'] }]);
  });

  it('reads our file and plain arrays, and skips items without a name or known type', () => {
    expect(parseLibraryJson('nope').error).toBe('invalid');
    expect(parseLibraryJson('{"x":1}').error).toBe('invalid');
    const r = parseLibraryJson(JSON.stringify([{ name: ' Saaz ', type: 'hop', status: 'approved', user_id: 'evil' }, { name: 'X', type: 'recipe' }, { type: 'hop' }]));
    expect(r.items).toEqual([{ name: 'Saaz', type: 'hop' }]);
    expect(r.skipped).toBe(2);
  });

  it('updates public items with the same type and name, keeps their id and owner, and adds the rest', () => {
    const library = [pub('h1', 'Saaz', 'hop', { alpha: 3.5 }), pub('h2', 'Cascade', 'hop', { alpha: 5.5 }), pub('m1', 'Saaz', 'fermentable')];
    let n = 0;
    const plan = planLibraryImport([
      { id: 'x', name: 'saaz', type: 'hop', alpha: 3.8 } as LibraryIngredient,
      { name: 'Cascade', type: 'hop', alpha: 5.5 } as LibraryIngredient,
      { name: 'Nelson Sauvin', type: 'hop', alpha: 12 } as LibraryIngredient,
      { name: 'Nelson Sauvin', type: 'hop', alpha: 99 } as LibraryIngredient,
    ], library, () => `new${++n}`);
    expect(plan.update).toEqual([{ ...library[0], name: 'saaz', alpha: 3.8 }]);
    expect(plan.unchanged).toBe(1);
    expect(plan.create).toEqual([{ id: 'new1', name: 'Nelson Sauvin', type: 'hop', alpha: 12, status: 'approved' }]);
  });
});
