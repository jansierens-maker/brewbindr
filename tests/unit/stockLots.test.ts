import { describe, expect, it } from 'vitest';
import { diffLots, draftQuantity, looseAmount, lotDraft, lotRow, lotsTotal, lotState, lotWarnings, stockTotal } from '../../services/stockLots';
import { makeBreweryBackup, planBreweryRestore, derivedId } from '../../services/backup';
import { StockLot } from '../../types';

const lot = (id: string, ingredient: string, date: string | null, extra: Partial<StockLot> = {}): StockLot =>
  ({ id, ingredient_type: 'culture', ingredient_id: ingredient, date, date_kind: 'best_before', ...extra });

describe('lot warnings', () => {
  const today = '2026-12-01';
  it('tells soon, past best-before and past use-by apart', () => {
    expect(lotState(10, 'best_before', 30)).toBe('soon');
    expect(lotState(0, 'use_by', 0)).toBe('soon');
    expect(lotState(31, 'best_before', 30)).toBeNull();
    expect(lotState(-1, 'best_before', 30)).toBe('expired');
    expect(lotState(-1, 'use_by', 30)).toBe('use_by_expired');
  });

  it('takes the batch that comes first, among those still there', () => {
    const m = lotWarnings([
      lot('a', 'c1', '2027-06-01'),
      lot('b', 'c1', '2026-12-20', { quantity: 2 }),
      lot('c', 'c1', '2026-11-01', { quantity: 0 }), // used up
      lot('d', 'c2', null),
      lot('e', 'c3', '2026-11-30', { date_kind: 'use_by' }),
    ], today, 30);
    expect(m.get('c1')).toMatchObject({ days: 19, state: 'soon', lot: { id: 'b' } });
    expect(m.has('c2')).toBe(false);
    expect(m.get('c3')?.state).toBe('use_by_expired');
  });

  it('prefers a use-by date on the same day', () => {
    const m = lotWarnings([lot('a', 'c1', '2026-12-10'), lot('b', 'c1', '2026-12-10', { date_kind: 'use_by' })], today, 30);
    expect(m.get('c1')?.lot.id).toBe('b');
  });
});

describe('lot form', () => {
  const ing = { ingredient_type: 'culture' as const, ingredient_id: 'c1' };
  it('turns typed values into a row', () => {
    expect(lotRow({ id: 'x', lot: ' G0921 ', date: '2027-03-31', date_kind: 'use_by', quantity: '2,5' }, ing))
      .toEqual({ id: 'x', ingredient_type: 'culture', ingredient_id: 'c1', lot: 'G0921', date: '2027-03-31', date_kind: 'use_by', quantity: 2.5 });
    expect(lotRow({ id: 'x', lot: '', date: '', date_kind: 'best_before', quantity: '' }, ing)).toMatchObject({ lot: null, date: null, quantity: null });
  });

  it('finds added, changed and removed batches', () => {
    const a = lot('a', 'c1', '2027-01-01', { lot: 'L1', quantity: 2 });
    const b = lot('b', 'c1', '2027-02-01');
    const changes = diffLots([a, b], [
      { ...lotDraft(a) },
      { id: 'new', lot: 'L3', date: '', date_kind: 'best_before', quantity: '1' },
    ], ing);
    expect(changes.remove).toEqual(['b']);
    expect(changes.update).toEqual([]);
    expect(changes.insert.map(l => l.id)).toEqual(['new']);
    expect(diffLots([a], [{ ...lotDraft(a), quantity: '1' }], ing).update[0]).toMatchObject({ id: 'a', quantity: 1 });
  });
});

describe('batches in a backup', () => {
  const backup = makeBreweryBackup({ id: 'brew-a', name: 'A' }, {
    cultures: [{ id: 'c1', status: 'private', data: { id: 'c1', name: 'US-05' } }],
    stock: [{ ingredient_type: 'culture', ingredient_id: 'c1', amount: 3, unit: 'zakje', target: null }],
    stock_lots: [
      { id: 'l1', ingredient_type: 'culture', ingredient_id: 'c1', lot: 'G0921', date: '2027-03-31', date_kind: 'use_by', quantity: 2 },
      { id: 'l2', ingredient_type: 'culture', ingredient_id: 'gone', lot: null, date: null, date_kind: 'best_before', quantity: null },
    ],
  });

  it('keeps batches in the same brewery and counts what is there', async () => {
    const plan = await planBreweryRestore(backup, 'brew-a', {}, new Set(['l1']));
    expect(plan.tables.stock_lots.map(l => l.id)).toEqual(['l1']);
    expect(plan.counts.stock_lots).toEqual({ added: 0, updated: 1 });
  });

  it('gives batches new ids in another brewery; they follow their ingredient and their photos follow them', async () => {
    const plan = await planBreweryRestore(backup, 'brew-b', {});
    const [l] = plan.tables.stock_lots;
    expect(l.id).toBe(await derivedId('brew-b', 'l1'));
    expect(l.ingredient_id).toBe(await derivedId('brew-b', 'c1'));
    expect(l).toMatchObject({ lot: 'G0921', date_kind: 'use_by', quantity: 2 });
    expect(plan.idMap.l1).toBe(l.id);
  });
});

describe('stock total and batches', () => {
  it('adds up the batches, ignoring empty quantities', () => {
    expect(lotsTotal([2, null, undefined, 1.5, -1])).toBe(3.5);
    expect(lotsTotal([])).toBe(0);
  });
  it('reads typed quantities', () => {
    expect(draftQuantity('1,5')).toBe(1.5);
    expect(draftQuantity('')).toBe(0);
    expect(draftQuantity('-2')).toBe(0);
  });
  it('splits the total into loose stock and batches', () => {
    expect(looseAmount(5, [2])).toBe(3);
    expect(looseAmount(5, [])).toBe(5);
    expect(looseAmount(1, [2])).toBe(0);
    expect(looseAmount(undefined, [null])).toBe(0);
    expect(looseAmount(0.3, [0.1, 0.1])).toBe(0.1);
  });
  it('makes the total from loose stock and batches', () => {
    expect(stockTotal(3, [2, null])).toBe(5);
    expect(stockTotal(0, [1, 1])).toBe(2);
    expect(stockTotal(-1, [1])).toBe(1);
  });
});
