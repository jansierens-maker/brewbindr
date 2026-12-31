import type { Culture, Fermentable, Hop, LibraryIngredient, Misc, Recipe } from '../types';
import { findByName, nameKey } from './duplicates';
import { allNames } from './itemI18n';

/**
 * Links an AI recipe to the library before it is saved: the user sees which ingredients are
 * known and which are new, and known ones get the values of the library instead of the AI's.
 */

/** The library types an AI recipe refers to */
export const AI_LIBRARY_TYPES = ['fermentable', 'hop', 'culture', 'misc', 'style'] as const;
export type AiLibraryType = typeof AI_LIBRARY_TYPES[number];
export type AiLibraryNames = Record<AiLibraryType, string[]>;

/** 'own': in the brewery's library, 'public': only in the public library, 'new': in neither */
export type IngredientOrigin = 'own' | 'public' | 'new';

/** Most names per type sent along with the request (the API refuses more) */
export const MAX_LIBRARY_NAMES = 150;
export const MAX_LIBRARY_NAME_LENGTH = 80;

const isOwn = (l: LibraryIngredient) => l.status === 'private' || !l.status;
const isPublic = (l: LibraryIngredient) => l.status === 'approved';

/** The names the AI may choose from: the brewery's own items first, then the public ones. */
export const libraryNamesForAi = (library: LibraryIngredient[]): AiLibraryNames => {
  const names = (type: AiLibraryType) => {
    const items = library.filter(l => l.type === type && l.misc_type !== 'water_agent');
    const byKey = new Map<string, string>();
    for (const l of [...items.filter(isOwn), ...items.filter(isPublic)]) {
      const name = (l.name || '').trim();
      const key = nameKey(name);
      if (key && name.length <= MAX_LIBRARY_NAME_LENGTH && !byKey.has(key)) byKey.set(key, name);
    }
    return [...byKey.values()].slice(0, MAX_LIBRARY_NAMES);
  };
  return Object.fromEntries(AI_LIBRARY_TYPES.map(type => [type, names(type)])) as AiLibraryNames;
};

/** A hop's name without words that only say it is a hop: "Citra Hops" and "Citra" are the same hop. */
const hopKey = (name?: string): string => {
  const key = nameKey(name);
  return key.replace(/\b(hops?|hop ?pellets?|pellets?|hopbellen|houblons?)\b/g, ' ').replace(/\s+/g, ' ').trim() || key;
};

/** The item with this name: exactly, in another language or as an alias, or (hops) apart from the word "hop". */
const findItem = (items: LibraryIngredient[], type: AiLibraryType, name: string): LibraryIngredient | undefined => {
  const exact = findByName(items, name);
  if (exact || type !== 'hop') return exact;
  const key = hopKey(name);
  return items.find(i => allNames(i).some(n => hopKey(n) === key));
};

/** The library item an ingredient stands for: the brewery's own first, then the public library. */
export const matchLibrary = (library: LibraryIngredient[], type: AiLibraryType, name: string | undefined): LibraryIngredient | undefined => {
  if (!name?.trim()) return undefined;
  const items = library.filter(l => l.type === type);
  return findItem(items.filter(isOwn), type, name) ?? findItem(items.filter(isPublic), type, name);
};

/** Where an ingredient of the editor comes from; undefined while it has no name yet. */
export const ingredientOrigin = (library: LibraryIngredient[], type: AiLibraryType, ing: { name?: string; libraryId?: string } | undefined): IngredientOrigin | undefined => {
  if (!ing?.name?.trim()) return undefined;
  const item = library.find(l => l.id === ing.libraryId) ?? matchLibrary(library, type, ing.name);
  if (!item) return 'new';
  return isPublic(item) ? 'public' : 'own';
};

/** The editor shows a dry hop's time in days; the AI sometimes gives minutes (7200 is 5 days). */
const hopTime = (h: Hop): Hop['time'] => {
  const value = h.time?.value ?? 0;
  if (h.use !== 'dry_hop') return { unit: 'minutes', value };
  return { unit: 'days', value: value >= 1440 ? Math.round(value / 1440) : value };
};

const linked = (item: LibraryIngredient) => ({ name: item.name, libraryId: item.id });
const hopForm = (form?: string): Pick<Hop, 'form'> => (form === 'leaf' || form === 'plug' || form === 'pellet' ? { form } : {});
const cultureForm = (form?: string): Pick<Culture, 'form'> | object =>
  (form === 'liquid' || form === 'dry' || form === 'slant' || form === 'culture' ? { form } : {});

/** Fills what the editor needs and links every ingredient the library knows, with the library's values. */
export const linkAiRecipe = (recipe: Recipe, library: LibraryIngredient[]): Recipe => {
  const ings: Partial<Recipe['ingredients']> = recipe.ingredients ?? {};
  const style = recipe.style?.name ? recipe.style : undefined;
  const styleItem = matchLibrary(library, 'style', style?.name);

  const fermentables = (ings.fermentables ?? []).filter(f => f.name?.trim()).map((f): Fermentable => {
    const base: Fermentable = { ...f, type: f.type || 'grain', amount: { unit: f.amount?.unit || 'kilograms', value: f.amount?.value ?? 0 } };
    const item = matchLibrary(library, 'fermentable', f.name);
    return item ? {
      ...base, ...linked(item),
      ...(item.color !== undefined ? { color: { value: item.color } } : {}),
      ...(item.yield ? { yield: { potential: { value: 1 + item.yield / 100 * 0.046 } } } : {}),
    } : base;
  });

  const hops = (ings.hops ?? []).filter(h => h.name?.trim()).map((h): Hop => {
    const base: Hop = {
      ...h, use: h.use || 'boil',
      amount: { unit: h.amount?.unit || 'grams', value: h.amount?.value ?? 0 },
      time: hopTime(h),
    };
    const item = matchLibrary(library, 'hop', h.name);
    return item ? { ...base, ...linked(item), ...(item.alpha ? { alpha_acid: { value: item.alpha } } : {}), ...hopForm(item.form) } : base;
  });

  const cultures = (ings.cultures ?? []).filter(c => c.name?.trim()).map((c): Culture => {
    const base: Culture = { ...c, type: c.type || 'ale', form: c.form || 'dry' };
    const item = matchLibrary(library, 'culture', c.name);
    return item ? { ...base, ...linked(item), ...(item.attenuation ? { attenuation: item.attenuation } : {}), ...cultureForm(item.form) } : base;
  });

  // Moment and amount are the recipe's; the library only gives the name and the kind
  const miscellaneous = (ings.miscellaneous ?? []).filter(m => m.name?.trim()).map((m): Misc => {
    const use = m.use || 'boil';
    const inBoil = use === 'boil' || use === 'mash';
    const base: Misc = {
      ...m, use, type: m.type || 'other',
      amount: { unit: m.amount?.unit || 'grams', value: m.amount?.value ?? 0 },
      time: { unit: m.time?.unit || (inBoil ? 'minutes' : 'days'), value: m.time?.value ?? 0 },
    };
    const item = matchLibrary(library, 'misc', m.name);
    return item ? { ...base, ...linked(item), ...(item.misc_type ? { type: item.misc_type } : {}) } : base;
  });

  return {
    ...recipe,
    // Without a style in the answer, the editor keeps the one it has
    ...(styleItem ? { style: { ...linked(styleItem), ...(styleItem.category ? { category: styleItem.category } : {}) } } : style ? { style } : {}),
    ingredients: { ...recipe.ingredients, fermentables, hops, cultures, miscellaneous },
  };
};
