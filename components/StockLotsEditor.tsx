import React from 'react';
import { useTranslation } from '../App';
import { LotDateKind } from '../types';
import { LotDraft, LOTS_PER_INGREDIENT } from '../services/stockLots';
import { PHOTOS_PER_ITEM } from '../services/photos';
import { PhotoDraft, PhotoField } from './PhotoField';

/** A batch in the stock form, with its packaging photos */
export interface LotEditDraft extends LotDraft {
  photos: PhotoDraft[];
}

export const newLotDraft = (): LotEditDraft => ({
  id: crypto.randomUUID(), lot: '', date: '', date_kind: 'best_before', quantity: '', photos: [],
});

interface Props {
  drafts: LotEditDraft[];
  onChange: (drafts: LotEditDraft[]) => void;
  /** "zakjes", "g", … for the quantity */
  unitLabel: string;
  warnDays: number;
}

const field = 'w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-bold text-[var(--color-text)]';
const label = 'block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1';

/** The batches of an ingredient: lot, date (THT or TGT), quantity and up to 2 photos each */
const StockLotsEditor: React.FC<Props> = ({ drafts, onChange, unitLabel, warnDays }) => {
  const { t } = useTranslation();
  const set = (id: string, patch: Partial<LotEditDraft>) => onChange(drafts.map(d => (d.id === id ? { ...d, ...patch } : d)));

  return (
    <div className="pt-3 border-t border-[var(--color-border)] space-y-3" data-testid="stock-lots">
      <p className="text-[10px] font-black text-[var(--color-text-muted)] uppercase tracking-widest">{t('stock_lots_label')}</p>
      {drafts.map((d, i) => (
        <fieldset key={d.id} className="p-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] space-y-2" data-testid="stock-lot">
          <legend className="sr-only">{t('stock_lot_n').replace('{n}', String(i + 1))}</legend>
          <div className="flex items-center justify-between">
            <p className="text-xs font-black text-[var(--color-text)]" aria-hidden="true">{t('stock_lot_n').replace('{n}', String(i + 1))}</p>
            <button type="button" onClick={() => onChange(drafts.filter(x => x.id !== d.id))}
              aria-label={t('stock_lot_remove')} title={t('stock_lot_remove')}
              className="w-8 h-8 rounded-full text-red-600 hover:bg-red-50">
              <i className="fas fa-trash text-xs" aria-hidden="true"></i>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`lot_no_${d.id}`} className={label}>{t('photo_lot')}</label>
              <input id={`lot_no_${d.id}`} name={`lot_no_${d.id}`} type="text" maxLength={60} value={d.lot}
                onChange={e => set(d.id, { lot: e.target.value })} className={field} />
            </div>
            <div>
              <label htmlFor={`lot_qty_${d.id}`} className={label}>{t('stock_lot_quantity')} ({unitLabel})</label>
              <input id={`lot_qty_${d.id}`} name={`lot_qty_${d.id}`} type="number" step="any" min="0" maxLength={10} value={d.quantity}
                placeholder={t('optional' as any)} onChange={e => set(d.id, { quantity: e.target.value })} className={field} />
            </div>
            <div>
              <label htmlFor={`lot_kind_${d.id}`} className={label}>{t('stock_lot_date_kind')}</label>
              <select id={`lot_kind_${d.id}`} name={`lot_kind_${d.id}`} value={d.date_kind}
                onChange={e => set(d.id, { date_kind: e.target.value as LotDateKind })} className={field}>
                <option value="best_before">{t('lot_kind_best_before')}</option>
                <option value="use_by">{t('lot_kind_use_by')}</option>
              </select>
            </div>
            <div>
              <label htmlFor={`lot_date_${d.id}`} className={label}>{t('stock_lot_date')}</label>
              <input id={`lot_date_${d.id}`} name={`lot_date_${d.id}`} type="date" maxLength={10} value={d.date}
                onChange={e => set(d.id, { date: e.target.value })} className={field} />
            </div>
          </div>
          <PhotoField id={`lot_photos_${d.id}`} label={t('stock_photos_label')} drafts={d.photos}
            onChange={photos => set(d.id, { photos })} max={PHOTOS_PER_ITEM.ingredient} />
        </fieldset>
      ))}
      {drafts.length < LOTS_PER_INGREDIENT && (
        <button type="button" onClick={() => onChange([...drafts, newLotDraft()])}
          className="w-full py-2.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--color-border)] text-xs font-black text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]">
          <i className="fas fa-plus mr-1.5" aria-hidden="true"></i>{t('stock_lot_add')}
        </button>
      )}
      <p className="text-[10px] text-[var(--color-text-xmuted)]">{t('stock_lots_hint').replace('{n}', String(warnDays))}</p>
    </div>
  );
};

export default StockLotsEditor;
