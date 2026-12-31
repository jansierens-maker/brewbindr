import type { Culture, Fermentable, Hop, LibraryIngredient, Misc, Recipe } from '../types';
import { linkAiRecipe, matchLibrary, MAX_LIBRARY_NAME_LENGTH, MAX_LIBRARY_NAMES, type AiLibraryNames, AI_LIBRARY_TYPES } from './aiRecipe';
import { nameKey } from './duplicates';
import type { IngredientKind } from './ingredientEdit';

/**
 * "Adapt with AI": the AI answers with changes only. This applies them to the recipe in the
 * editor, so everything it does not name (links, mash, water, targets) stays as it is, and lists
 * what differs for the before/after overview. The values (OG, IBU …) are the app's own.
 */

export type Verdict = 'good' | 'possible' | 'not_advised';

export interface AiChange {
  action: 'add' | 'change' | 'remove';
  kind: IngredientKind;
  /** Place in the recipe's own list (change and remove) */
  index?: number;
  name?: string;
  amount?: number;
  unit?: string;
  use?: string;
  time?: number;
  type?: string;
  alpha_acid?: number;
  color_srm?: number;
  potential?: number;
  attenuation?: number;
  reason?: string;
}

export interface RecipeProposal {
  verdict: Verdict;
  explanation: string;
  changes: AiChange[];
  boil_time?: number;
  mash_temp?: number;
  notes?: string;
}

type Ingredient = Fermentable | Hop | Culture | Misc;
type ListKey = 'fermentables' | 'hops' | 'cultures' | 'miscellaneous';
const LIST: Record<IngredientKind, ListKey> = { fermentable: 'fermentables', hop: 'hops', culture: 'cultures', misc: 'miscellaneous' };

/** One line of the overview; `before` is missing for something new, `after` for something removed */
export interface ChangeRow {
  kind: IngredientKind;
  before?: Ingredient;
  after?: Ingredient;
  reason?: string;
}

export interface AppliedProposal {
  recipe: Recipe;
  rows: ChangeRow[];
  boilTime?: { from: number; to: number };
  mashTemp?: { from: number; to: number };
  notesChanged: boolean;
}

const UNITS: Record<IngredientKind, string[]> = {
  fermentable: ['kilograms', 'pounds'], hop: ['grams', 'ounces'], culture: ['grams', 'items'], misc: ['grams', 'ounces', 'ml', 'items'],
};
const USES: Partial<Record<IngredientKind, string[]>> = {
  hop: ['mash', 'first_wort', 'boil', 'whirlpool', 'dry_hop'], misc: ['mash', 'boil', 'primary', 'secondary', 'bottling'],
};
const TYPES: Partial<Record<IngredientKind, string[]>> = {
  fermentable: ['grain', 'adjunct', 'sugar', 'extract', 'dry_extract'], culture: ['ale', 'lager', 'wheat', 'wine', 'champagne'],
  misc: ['spice', 'herb', 'flavor', 'fining', 'other'],
};
const inDays = (kind: IngredientKind, use: string | undefined) =>
  kind === 'hop' ? use === 'dry_hop' : kind === 'misc' && (use === 'primary' || use === 'secondary' || use === 'bottling');
const within = (v: number | undefined, min: number, max: number): number | undefined => (v !== undefined && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

/** Longest notes sent along; with longer ones the AI has not seen everything, so its new text is not used */
const MAX_NOTES = 3000;
/** The editor's own limit */
const MAX_NEW_NOTES = 2000;

type MashStepTemp = { temperature?: number; step_temp?: number; duration?: number; step_time?: number };
const stepTemp = (s: MashStepTemp) => s.temperature ?? s.step_temp;
/** The main rest: the longest step between 60 and 80 °C */
const mainStep = (recipe: Recipe): number => {
  let best = -1;
  (recipe.mash?.steps ?? []).forEach((s, i, all) => {
    const temp = stepTemp(s);
    if (temp === undefined || temp < 60 || temp > 80) return;
    if (best < 0 || (s.duration ?? s.step_time ?? 0) > (all[best].duration ?? all[best].step_time ?? 0)) best = i;
  });
  return best;
};

/** What the AI needs of a recipe: no ids, owners or links, and each ingredient with its index. */
export const recipeForAi = (recipe: Recipe, stats: { og: number; fg: number; abv: number; ibu: number; color: number }) => {
  const { fermentables = [], hops = [], cultures = [], miscellaneous = [] } = recipe.ingredients;
  return {
    name: recipe.name,
    style: recipe.style?.name,
    type: recipe.type,
    batch_size: recipe.batch_size,
    boil_time: recipe.boil_time?.value,
    brewhouse_efficiency: recipe.efficiency?.brewhouse,
    mash: (recipe.mash?.steps ?? []).map(s => ({ temp: stepTemp(s), minutes: s.duration ?? s.step_time })),
    target: recipe.target,
    estimated: { og: stats.og, fg: stats.fg, abv: stats.abv, ibu: stats.ibu, color_srm: stats.color },
    fermentables: fermentables.map((f, index) => ({ index, name: f.name, type: f.type, amount: f.amount?.value, unit: f.amount?.unit, color_srm: f.color?.value })),
    hops: hops.map((h, index) => ({ index, name: h.name, use: h.use, amount: h.amount?.value, unit: h.amount?.unit, time: h.time?.value, time_unit: h.use === 'dry_hop' ? 'days' : 'minutes', alpha_acid: h.alpha_acid?.value })),
    cultures: cultures.map((c, index) => ({ index, name: c.name, type: c.type, form: c.form, attenuation: c.attenuation })),
    // Water salts belong to the water card, not to this list
    misc: miscellaneous.map((m, index) => ({ index, name: m.name, type: m.type, use: m.use, amount: m.amount?.value, unit: m.amount?.unit, time: m.time?.value, time_unit: m.time?.unit })).filter(m => m.type !== 'water_agent'),
    notes: recipe.notes?.slice(0, MAX_NOTES),
  };
};

/** What the brewery has: "Citra (120 grams)", per type. */
export const stockForAi = (library: LibraryIngredient[]): AiLibraryNames => {
  const lines = (type: string) => library
    .filter(l => l.type === type && (l.status === 'private' || !l.status) && l.misc_type !== 'water_agent' && (l.stock?.amount ?? 0) > 0)
    .map(l => `${l.name} (${l.stock!.amount} ${l.stock!.unit})`)
    .filter(s => s.length <= MAX_LIBRARY_NAME_LENGTH)
    .slice(0, MAX_LIBRARY_NAMES);
  return Object.fromEntries(AI_LIBRARY_TYPES.map(type => [type, type === 'style' ? [] : lines(type)])) as AiLibraryNames;
};

/** An ingredient with the library's link and values, as for a generated recipe */
const link = (kind: IngredientKind, ing: Ingredient, library: LibraryIngredient[]): Ingredient => {
  const mini = { ingredients: { fermentables: [], hops: [], cultures: [], miscellaneous: [], [LIST[kind]]: [ing] } } as unknown as Recipe;
  return (linkAiRecipe(mini, library).ingredients[LIST[kind]] as Ingredient[])[0];
};

/** Any ingredient's fields: which ones there are depends on the kind */
interface LooseIngredient { name?: string; libraryId?: string; use?: string; amount?: { unit: string; value: number }; time?: { unit: string; value: number } }

/** The ingredient after a change; another name makes it another ingredient, without the old one's values. */
const changed = (kind: IngredientKind, before: Ingredient | undefined, c: AiChange, library: LibraryIngredient[]): Ingredient => {
  const old = (before ?? {}) as LooseIngredient;
  const given = c.name?.trim().slice(0, 100) || old.name || '';
  // "Citra" for "Citra Hops" is the same library item, not another hop
  const same = !!before && (nameKey(given) === nameKey(old.name) || (!!old.libraryId && matchLibrary(library, kind, given)?.id === old.libraryId));
  const other = !same;
  const name = same ? old.name : given;

  const next: Record<string, unknown> = { ...old, name };
  if (other) for (const key of ['libraryId', 'alpha_acid', 'color', 'yield', 'attenuation']) delete next[key];

  // 0 means that the AI gave none
  const amount = c.amount ? within(c.amount, 0, 100000) : undefined;
  if (kind !== 'culture' || old.amount || amount !== undefined) {
    const unit = c.unit && UNITS[kind].includes(c.unit) ? c.unit : old.amount?.unit ?? UNITS[kind][0];
    // A unit without an amount would change what the number means
    next.amount = amount === undefined ? { unit: old.amount?.unit ?? unit, value: old.amount?.value ?? 0 } : { unit, value: amount };
  }
  if (other && c.type && TYPES[kind]?.includes(c.type)) next.type = c.type;
  else if (!before) next.type = { fermentable: 'grain', culture: 'ale', misc: 'other', hop: undefined }[kind];
  if (USES[kind]) {
    const use = c.use && USES[kind]!.includes(c.use) ? c.use : old.use ?? 'boil';
    const days = inDays(kind, use);
    const time = within(c.time, 0, 1000);
    const moved = !!before && days !== inDays(kind, old.use);
    next.use = use;
    if (time !== undefined || !old.time || moved) next.time = { unit: days ? 'days' : 'minutes', value: time ?? (moved || !old.time ? (days ? 3 : 0) : old.time.value) };
  }
  if (other) {
    const alpha = within(c.alpha_acid, 0.1, 30);
    const color = within(c.color_srm, 0, 700);
    const potential = within(c.potential, 1, 1.05);
    const attenuation = within(c.attenuation, 1, 100);
    if (kind === 'hop') next.alpha_acid = { value: alpha ?? 5 };
    if (kind === 'fermentable') { next.color = { value: color ?? 2 }; if (potential) next.yield = { potential: { value: potential } }; }
    if (kind === 'culture') next.attenuation = attenuation ?? 75;
    return link(kind, next as unknown as Ingredient, library);
  }
  return next as unknown as Ingredient;
};

/** Applies a proposal; what it says about ingredients that are not there is left out. */
export const applyProposal = (recipe: Recipe, proposal: RecipeProposal, library: LibraryIngredient[]): AppliedProposal => {
  const rows: ChangeRow[] = [];
  const lists = Object.fromEntries((Object.keys(LIST) as IngredientKind[]).map(kind =>
    [kind, [...((recipe.ingredients[LIST[kind]] as Ingredient[] | undefined) ?? [])]])) as Record<IngredientKind, (Ingredient | null)[]>;
  const done = new Set<string>();

  for (const c of proposal.changes) {
    const list = lists[c.kind];
    if (!list) continue;
    if (c.action === 'add') {
      if (!c.name?.trim()) continue;
      const after = changed(c.kind, undefined, c, library);
      list.push(after);
      rows.push({ kind: c.kind, after, reason: c.reason });
      continue;
    }
    const index = c.index ?? -1;
    const original = (recipe.ingredients[LIST[c.kind]] as Ingredient[] | undefined)?.[index];
    // Unknown, or named twice: the first change counts
    if (!original || done.has(`${c.kind}:${index}`)) continue;
    done.add(`${c.kind}:${index}`);
    if (c.action === 'remove') {
      list[index] = null;
      rows.push({ kind: c.kind, before: original, reason: c.reason });
      continue;
    }
    const after = changed(c.kind, original, c, library);
    if (JSON.stringify(after) === JSON.stringify(original)) continue;
    list[index] = after;
    rows.push({ kind: c.kind, before: original, after, reason: c.reason });
  }

  const kept = (kind: IngredientKind) => lists[kind].filter(i => i !== null);
  let next: Recipe = {
    ...recipe,
    ingredients: {
      ...recipe.ingredients,
      fermentables: kept('fermentable') as Fermentable[], hops: kept('hop') as Hop[],
      cultures: kept('culture') as Culture[], miscellaneous: kept('misc') as Misc[],
    },
  };

  let boilTime: AppliedProposal['boilTime'];
  const boil = within(proposal.boil_time, 1, 300);
  if (boil !== undefined && boil !== recipe.boil_time?.value) {
    boilTime = { from: recipe.boil_time?.value ?? 0, to: boil };
    next = { ...next, boil_time: { unit: 'minutes', value: boil } };
  }

  let mashTemp: AppliedProposal['mashTemp'];
  const temp = within(proposal.mash_temp, 60, 80);
  const main = mainStep(recipe);
  if (temp !== undefined && main >= 0 && recipe.mash && stepTemp(recipe.mash.steps[main]) !== temp) {
    mashTemp = { from: stepTemp(recipe.mash.steps[main])!, to: temp };
    next = { ...next, mash: { ...recipe.mash, steps: recipe.mash.steps.map((s, i) => (i !== main ? s : {
      ...s, ...(s.temperature !== undefined ? { temperature: temp } : {}), ...(s.step_temp !== undefined ? { step_temp: temp } : {}),
    })) } };
  }

  const notes = proposal.notes?.trim().slice(0, MAX_NEW_NOTES);
  const notesChanged = !!notes && notes !== (recipe.notes ?? '').trim() && (recipe.notes?.length ?? 0) <= MAX_NOTES;
  if (notesChanged) next = { ...next, notes };

  return { recipe: next, rows, boilTime, mashTemp, notesChanged };
};

export const hasChanges = (a: AppliedProposal) => a.rows.length > 0 || !!a.boilTime || !!a.mashTemp || a.notesChanged;
