import { supabase } from './supabaseClient';
import { StockLot } from '../types';
import { LotChanges } from './stockLots';

export const stockLotService = {
  /** Every batch of the brewery's stock, oldest first; empty when they cannot be read */
  async list(breweryId: string): Promise<StockLot[]> {
    const client = supabase;
    if (!client) return [];
    const { data, error } = await client.from('stock_lots').select('*').eq('brewery_id', breweryId).order('created_at');
    if (error) {
      console.error('Batches could not be read:', error.message);
      return [];
    }
    return (data || []).map(l => ({ ...l, quantity: l.quantity === null ? null : Number(l.quantity) })) as StockLot[];
  },

  /** Saves what the form changed; throws with the database message (e.g. stock_lot_limit) */
  async save(changes: LotChanges, breweryId: string) {
    const client = supabase;
    if (!client) return;
    if (changes.remove.length) {
      const { error } = await client.from('stock_lots').delete().in('id', changes.remove);
      if (error) throw new Error(error.message);
    }
    for (const lot of changes.update) {
      const { error } = await client.from('stock_lots')
        .update({ lot: lot.lot, date: lot.date, date_kind: lot.date_kind, quantity: lot.quantity }).eq('id', lot.id);
      if (error) throw new Error(error.message);
    }
    if (changes.insert.length) {
      const { error } = await client.from('stock_lots').insert(changes.insert.map(l => ({ ...l, brewery_id: breweryId })));
      if (error) throw new Error(error.message);
    }
  },
};
