import type { LibraryIngredient } from '../types';
import type { Language, TranslationKey } from './i18n';
import { ITEM_LANGS, displayName, textFieldsFor } from './itemI18n';
import { ingredientSearchText, matchesQuery, normalizeText } from './search';
import { waterKind } from './waterProfiles';

/**
 * The public library, one pattern for every kind of item: what a list row shows, what it
 * is filtered and sorted on, and how complete its translations are. The screens read this
 * configuration instead of having their own code per type.
 */

export type LibrarySection = 'ingredients' | 'mash_profile' | 'style' | 'equipment' | 'water';
export type LibraryItemType = 'fermentable' | 'hop' | 'culture' | 'misc' | 'style' | 'mash_profile' | 'equipment' | 'water';

/** The types shown on a screen; ingredients have a tab per type. */
export const SECTION_TYPES: Record<LibrarySection, LibraryItemType[]> = {
  ingredients: ['fermentable', 'hop', 'culture', 'misc'],
  mash_profile: ['mash_profile'],
  style: ['style'],
  equipment: ['equipment'],
  water: ['water'],
};

export const TYPE_LABEL: Record<LibraryItemType, TranslationKey> = {
  fermentable: 'malt', hop: 'hops', culture: 'yeast_lib', misc: 'miscs_label', style: 'style_label',
  mash_profile: 'tab_mash_profiles', equipment: 'lib_tab_equipment', water: 'tab_water_profiles',
};

/** The section (screen) an item type is shown on. */
export const sectionOf = (type: string): LibrarySection =>
  (Object.keys(SECTION_TYPES) as LibrarySection[]).find(s => (SECTION_TYPES[s] as string[]).includes(type)) ?? 'ingredients';

// ---- The number a type is filtered and sorted on ----

const mid = (lo?: number, hi?: number) =>
  lo !== undefined && hi !== undefined ? (lo + hi) / 2 : lo ?? hi;

/** Mash steps were saved with two spellings over time (temperature/duration and step_temp/step_time). */
export const stepTemp = (s: { temperature?: number; step_temp?: number }) => s.temperature ?? s.step_temp;
export const stepTime = (s: { duration?: number; step_time?: number }) => s.duration ?? s.step_time;

/** Total time of a mash profile in minutes. */
export const mashMinutes = (i: Pick<LibraryIngredient, 'steps'>) =>
  (i.steps ?? []).reduce((sum, s) => sum + (stepTime(s) ?? 0), 0);

export interface ValueField {
  label: TranslationKey;
  unit: string;
  get: (i: LibraryIngredient) => number | undefined;
  /** Colour: shown and filtered in the user's colour scale */
  color?: boolean;
  step?: number;
}

const VALUE_FIELDS: Partial<Record<LibraryItemType, ValueField>> = {
  fermentable: { label: 'color', unit: 'SRM', get: i => i.color, color: true, step: 1 },
  hop: { label: 'filters_alpha', unit: '%', get: i => i.alpha },
  culture: { label: 'filters_attenuation', unit: '%', get: i => i.attenuation, step: 1 },
  style: { label: 'abv_label', unit: '%', get: i => mid(i.abv_min, i.abv_max) },
  mash_profile: { label: 'lib_total_time', unit: 'min', get: i => (i.steps?.length ? mashMinutes(i) : undefined), step: 5 },
  equipment: { label: 'batch_size', unit: 'L', get: i => i.batch_size, step: 1 },
  water: { label: 'lib_sulfate_chloride', unit: '', get: i => (i.chloride ? (i.sulfate ?? 0) / i.chloride : undefined) },
};

export const valueField = (type: string): ValueField | undefined => VALUE_FIELDS[type as LibraryItemType];

// ---- A choice per type (form, kind, category …) ----

export interface GroupField {
  label: TranslationKey;
  get: (i: LibraryIngredient) => string | undefined;
  /** The label of a value; without it the value is shown as it is (e.g. a style category) */
  optionLabel?: Partial<Record<string, TranslationKey>>;
}

const GROUP_FIELDS: Partial<Record<LibraryItemType, GroupField>> = {
  hop: { label: 'hop_form', get: i => i.form, optionLabel: { pellet: 'hop_form_pellet', leaf: 'hop_form_leaf', plug: 'hop_form_plug' } },
  culture: { label: 'form_label', get: i => i.form, optionLabel: { dry: 'yeast_dry', liquid: 'yeast_liquid' } },
  misc: { label: 'misc_type', get: i => i.misc_type, optionLabel: { spice: 'misc_spice', fining: 'misc_fining', water_agent: 'misc_water_agent', herb: 'misc_herb', flavor: 'misc_flavor', other: 'misc_other' } },
  style: { label: 'style_category', get: i => i.category?.trim() || undefined },
  equipment: { label: 'equipment_type_label', get: i => i.equipment_type, optionLabel: { biab: 'biab', all_in_one: 'all_in_one', two_vessel: 'two_vessel', three_vessel: 'three_vessel', rims: 'rims', herms: 'herms', custom: 'custom' } },
  water: { label: 'water_kind_label', get: i => waterKind(i), optionLabel: { base: 'water_group_base', target: 'water_group_target' } },
};

export const groupField = (type: string): GroupField | undefined => GROUP_FIELDS[type as LibraryItemType];

/** The values of the group field that occur in these items, sorted. */
export const groupValues = (items: LibraryIngredient[], field: GroupField): string[] =>
  [...new Set(items.map(field.get).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));

// ---- Translations ----

/** Whether an item is complete in a language: its name (product names need none) and every description it has. */
export const completeIn = (i: LibraryIngredient, lang: Language): boolean => {
  const name = i.name_kind === 'product' || !!i.names?.[lang]?.trim();
  const texts = textFieldsFor(i.type).every(f => !(i[f] || ITEM_LANGS.some(x => i.i18n?.[x]?.[f])) || !!i.i18n?.[lang]?.[f]?.trim());
  return name && texts;
};

export const missingTranslation = (i: LibraryIngredient) => ITEM_LANGS.some(l => !completeIn(i, l));

// ---- Filtering and sorting ----

export interface LibraryFilters {
  min?: number;
  max?: number;
  group?: string;
  /** Only items whose translation is not complete */
  untranslated?: boolean;
}

export type LibrarySort = 'name' | 'value_asc' | 'value_desc';

const inRange = (v: number | undefined, min?: number, max?: number) =>
  (min === undefined && max === undefined) || (v !== undefined && (min === undefined || v >= min) && (max === undefined || v <= max));

/** Whether an item matches the search (every word, case and accents ignored) and the filters. Range values are in the stored unit. */
export const libraryItemMatches = (i: LibraryIngredient, query: string, f: LibraryFilters): boolean => {
  const value = valueField(i.type);
  const group = groupField(i.type);
  return matchesQuery(ingredientSearchText(i), query)
    && (!value || inRange(value.get(i), f.min, f.max))
    && (!group || !f.group || group.get(i) === f.group)
    && (!f.untranslated || missingTranslation(i));
};

export const sortLibraryItems = (items: LibraryIngredient[], sort: LibrarySort, lang: Language | string): LibraryIngredient[] => {
  const name = (i: LibraryIngredient) => normalizeText(displayName(i, lang));
  const byName = (a: LibraryIngredient, b: LibraryIngredient) => name(a).localeCompare(name(b));
  if (sort === 'name') return [...items].sort(byName);
  return [...items].sort((a, b) => {
    const va = valueField(a.type)?.get(a), vb = valueField(b.type)?.get(b);
    // Items without the value go last either way
    if (va === undefined || vb === undefined) return (va === undefined ? 1 : 0) - (vb === undefined ? 1 : 0) || byName(a, b);
    return (sort === 'value_asc' ? va - vb : vb - va) || byName(a, b);
  });
};

// ---- Reviewing submissions ----

/** Fields that are about the item itself, not about who owns it or how it is shown. */
const BOOKKEEPING = new Set(['id', 'user_id', 'brewery_id', 'status', 'type', 'name', 'names', 'name_kind', 'aliases', 'i18n', 'review', 'stock', 'is_default', 'libraryId']);

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * A submission merged into a public item with the same name: the public item keeps its own
 * values, owner and main name; what it lacks is filled in from the submission (fields,
 * translations), and the submission's names become aliases.
 */
export const mergeSubmission = (existing: LibraryIngredient, submission: LibraryIngredient): LibraryIngredient => {
  const merged: Record<string, unknown> = { ...existing };
  for (const [k, v] of Object.entries(submission)) {
    if (BOOKKEEPING.has(k) || isEmpty(v)) continue;
    if (isEmpty(merged[k])) merged[k] = v;
  }
  const known = new Set([existing.name, ...Object.values(existing.names ?? {}), ...(existing.aliases ?? [])].filter(Boolean).map(n => normalizeText(n!.trim())));
  const aliases = [...(existing.aliases ?? [])];
  for (const n of [submission.name, ...Object.values(submission.names ?? {}), ...(submission.aliases ?? [])]) {
    const k = n ? normalizeText(n.trim()) : '';
    if (k && !known.has(k)) { known.add(k); aliases.push(n!.trim()); }
  }
  if (aliases.length) merged.aliases = aliases;
  const i18n: LibraryIngredient['i18n'] = { ...existing.i18n };
  for (const l of ITEM_LANGS) {
    const add = submission.i18n?.[l];
    if (!add) continue;
    const own = { ...i18n[l] };
    for (const [f, text] of Object.entries(add)) if (text?.trim() && !own[f as keyof typeof own]?.trim()) own[f as keyof typeof own] = text;
    i18n[l] = own;
  }
  if (Object.keys(i18n).length) merged.i18n = i18n;
  return merged as unknown as LibraryIngredient;
};
