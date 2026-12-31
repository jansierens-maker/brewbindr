// Checks the model's recipe before it goes to the app. Files under api/_lib are not routes.

interface Schema {
  type: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: string[];
}

const MAX_ITEMS = 50;
const MAX_TEXT = 5000;

/**
 * Keeps only what the schema describes: unknown fields, wrong types and values outside an enum
 * are dropped. An object without one of its required fields is undefined as a whole, and so is a
 * list with such an object: a recipe that silently misses an ingredient is worse than no recipe.
 */
export const cleanBySchema = (schema: Schema, value: unknown): unknown => {
  switch (schema.type) {
    case 'OBJECT': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const out: Record<string, unknown> = {};
      for (const [key, sub] of Object.entries(schema.properties ?? {})) {
        const v = cleanBySchema(sub, (value as Record<string, unknown>)[key]);
        if (v !== undefined) out[key] = v;
      }
      return (schema.required ?? []).every(key => key in out) ? out : undefined;
    }
    case 'ARRAY': {
      if (!Array.isArray(value)) return undefined;
      const items = value.slice(0, MAX_ITEMS).map(v => ({ v, clean: cleanBySchema(schema.items!, v) }));
      if (items.some(i => i.clean === undefined && i.v && typeof i.v === 'object')) return undefined;
      return items.map(i => i.clean).filter(c => c !== undefined);
    }
    case 'NUMBER':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    default:
      if (typeof value !== 'string' || (schema.enum && !schema.enum.includes(value))) return undefined;
      return value.slice(0, MAX_TEXT);
  }
};

/** The recipe from the model's answer, or null when it is no usable recipe */
export const parseRecipeAnswer = (schema: Schema, text: string | undefined): Record<string, unknown> | null => {
  let raw: unknown;
  try { raw = JSON.parse(text || ''); } catch { return null; }
  return (cleanBySchema(schema, raw) as Record<string, unknown> | undefined) ?? null;
};

/**
 * An attempt whose answer can be used, or an error that lets the next model try. `problem` says what
 * is missing (field names only: it ends up in the log).
 */
export const usableAnswer = <T extends { text?: string }>(schema: Schema, answer: T, problem: (data: any) => string | undefined): { answer: T; data: Record<string, unknown> } => {
  const data = parseRecipeAnswer(schema, answer.text);
  const missing = data ? problem(data) : 'a required field';
  if (!data || missing) throw new Error(`INCOMPLETE answer: ${missing}`);
  return { answer, data };
};

type Amounts = { amount?: { value?: number } }[] | undefined;

/** Why a generated recipe cannot be used: without amounts every value would be zero */
export const recipeProblem = (recipe: { ingredients: Record<string, Amounts> }): string | undefined => {
  const { fermentables, hops, miscellaneous } = recipe.ingredients;
  if (!fermentables?.length) return 'no fermentables';
  const empty = Object.entries({ fermentables, hops, miscellaneous }).find(([, list]) => list?.some(i => !((i.amount?.value ?? 0) > 0)));
  return empty && `${empty[0]} without amount`;
};
