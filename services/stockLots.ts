import { LotDateKind, StockLot } from '../types';
import { daysUntil } from './photos';

/** Batches per ingredient (the database enforces the same number) */
export const LOTS_PER_INGREDIENT = 20;

/**
 * 'soon': within the warning period (or today); 'expired': past a best-before date (often still
 * usable); 'use_by_expired': past a use-by date (do not use).
 */
export type LotState = 'soon' | 'expired' | 'use_by_expired';

export interface LotWarning {
  lot: StockLot;
  days: number;
  state: LotState | null;
}

export const lotState = (days: number, kind: LotDateKind, warnDays: number): LotState | null =>
  days < 0 ? (kind === 'use_by' ? 'use_by_expired' : 'expired') : days <= warnDays ? 'soon' : null;

/**
 * Per ingredient id: the batch with a date that comes first, among the batches still there
 * (no quantity given, or more than 0). A use-by date wins over a best-before date on the same day.
 */
export const lotWarnings = (lots: StockLot[], today: string, warnDays: number): Map<string, LotWarning> => {
  const out = new Map<string, LotWarning>();
  for (const lot of lots) {
    if (!lot.date || (lot.quantity !== null && lot.quantity !== undefined && !(lot.quantity > 0))) continue;
    const date = lot.date.slice(0, 10);
    const known = out.get(lot.ingredient_id);
    const knownDate = known?.lot.date?.slice(0, 10);
    if (known && knownDate! < date) continue;
    if (known && knownDate === date && !(lot.date_kind === 'use_by' && known.lot.date_kind !== 'use_by')) continue;
    const days = daysUntil(date, today);
    out.set(lot.ingredient_id, { lot, days, state: lotState(days, lot.date_kind, warnDays) });
  }
  return out;
};

/** A batch in the stock form; quantity as typed */
export interface LotDraft {
  id: string;
  lot: string;
  date: string;
  date_kind: LotDateKind;
  quantity: string;
}

export const lotDraft = (lot: StockLot): LotDraft => ({
  id: lot.id, lot: lot.lot ?? '', date: lot.date?.slice(0, 10) ?? '', date_kind: lot.date_kind,
  quantity: lot.quantity === null || lot.quantity === undefined ? '' : String(lot.quantity),
});

/** The row to store for a draft; an empty or unreadable quantity is "not counted" */
export const lotRow = (d: LotDraft, ingredient: Pick<StockLot, 'ingredient_type' | 'ingredient_id'>): StockLot => {
  const q = parseFloat(d.quantity.replace(',', '.'));
  return {
    id: d.id,
    ingredient_type: ingredient.ingredient_type,
    ingredient_id: ingredient.ingredient_id,
    lot: d.lot.trim() ? d.lot.trim().slice(0, 60) : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null,
    date_kind: d.date_kind,
    quantity: Number.isFinite(q) && q >= 0 ? q : null,
  };
};

export interface LotChanges { insert: StockLot[]; update: StockLot[]; remove: string[] }

/** What saving the form changes in an ingredient's batches */
export const diffLots = (
  original: StockLot[], drafts: LotDraft[], ingredient: Pick<StockLot, 'ingredient_type' | 'ingredient_id'>,
): LotChanges => {
  const before = new Map(original.map(l => [l.id, l]));
  const kept = new Set(drafts.map(d => d.id));
  const same = (a: StockLot, b: StockLot) =>
    (a.lot ?? null) === (b.lot ?? null) && (a.date?.slice(0, 10) ?? null) === (b.date ?? null)
    && a.date_kind === b.date_kind && (a.quantity ?? null) === (b.quantity ?? null);
  const insert: StockLot[] = [], update: StockLot[] = [];
  for (const d of drafts) {
    const row = lotRow(d, ingredient);
    const old = before.get(d.id);
    if (!old) insert.push(row);
    else if (!same(old, row)) update.push(row);
  }
  return { insert, update, remove: original.filter(l => !kept.has(l.id)).map(l => l.id) };
};
