import type { LibraryIngredient } from '../types';
import { nameKey } from './duplicates';
import { SECTION_TYPES } from './libraryTypes';

/**
 * Export and import of public library items as JSON, with their translations, aliases and
 * every field of their type. Who owns an item and its review status stay out of the file.
 */

export const LIBRARY_FILE_FORMAT = 'brewbindr-library';
const MAX_ITEMS = 2000;
const KNOWN_TYPES = new Set<string>(Object.values(SECTION_TYPES).flat());
const LOCAL_ONLY = ['user_id', 'brewery_id', 'status', 'stock', 'is_default', 'review', 'libraryId', '_table'];

const strip = (i: LibraryIngredient): LibraryIngredient => {
  const out = { ...i } as Record<string, unknown>;
  for (const k of LOCAL_ONLY) delete out[k];
  return out as unknown as LibraryIngredient;
};

/** JSON with the keys sorted, to compare two items whatever the order of their fields. */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v);

export const libraryToJson = (items: LibraryIngredient[]): string =>
  JSON.stringify({ format: LIBRARY_FILE_FORMAT, version: 1, exported_at: new Date().toISOString(), items: items.map(strip) }, null, 2);

export interface ParsedLibrary { items: LibraryIngredient[]; skipped: number; error?: 'invalid' | 'too_many' }

/** Reads a library file (our format, or a plain array of items). Items without a known type or a name are skipped. */
export const parseLibraryJson = (text: string): ParsedLibrary => {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { items: [], skipped: 0, error: 'invalid' }; }
  const list = Array.isArray(data) ? data : (data as { items?: unknown })?.items;
  if (!Array.isArray(list)) return { items: [], skipped: 0, error: 'invalid' };
  if (list.length > MAX_ITEMS) return { items: [], skipped: 0, error: 'too_many' };
  const items: LibraryIngredient[] = [];
  for (const raw of list) {
    const i = raw as Partial<LibraryIngredient> | null;
    const name = typeof i?.name === 'string' ? i.name.trim().slice(0, 100) : '';
    if (!i || typeof i !== 'object' || !name || typeof i.type !== 'string' || !KNOWN_TYPES.has(i.type)) continue;
    items.push(strip({ ...(i as LibraryIngredient), name }));
  }
  return { items, skipped: list.length - items.length };
};

export interface ImportPlan {
  /** New public items (new ids) */
  create: LibraryIngredient[];
  /** Public items with the same type and name, with the file's values (id and owner kept) */
  update: LibraryIngredient[];
  /** Already exactly like this */
  unchanged: number;
}

/** What importing these items into the public library does: update items with the same type and name, add the others. */
export const planLibraryImport = (items: LibraryIngredient[], library: LibraryIngredient[], newId: () => string = () => crypto.randomUUID()): ImportPlan => {
  const plan: ImportPlan = { create: [], update: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const item of items) {
    const key = `${item.type}:${nameKey(item.name)}`;
    if (seen.has(key)) continue; // the first one of a name in the file counts
    seen.add(key);
    const existing = library.find(l => l.status === 'approved' && l.type === item.type && nameKey(l.name) === nameKey(item.name));
    if (!existing) {
      plan.create.push({ ...item, id: newId(), status: 'approved' });
      continue;
    }
    const { id: _id, ...values } = item;
    const updated: LibraryIngredient = { ...existing, ...values, id: existing.id, user_id: existing.user_id, brewery_id: existing.brewery_id, status: 'approved' };
    if (stable(strip(updated)) === stable(strip(existing))) plan.unchanged++;
    else plan.update.push(updated);
  }
  return plan;
};
