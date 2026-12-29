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
 * are dropped. An object without one of its required fields is undefined as a whole.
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
    case 'ARRAY':
      return Array.isArray(value)
        ? value.slice(0, MAX_ITEMS).map(v => cleanBySchema(schema.items!, v)).filter(v => v !== undefined)
        : undefined;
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
