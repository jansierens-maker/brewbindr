// The library names the browser sends with a recipe request. Files under api/_lib are not routes.

const TYPES = { fermentable: 'Fermentables', hop: 'Hops', culture: 'Yeasts', misc: 'Other ingredients', style: 'Beer styles' } as const;
/** Same limits as services/aiRecipe.ts */
const MAX_NAMES = 150;
const MAX_LENGTH = 80;

/**
 * The names as text for the prompt, one line per type; '' when there are none and null when the
 * request is not valid. Tags are taken out, so a name cannot close the <LIBRARY> block.
 */
export const libraryText = (library: unknown): string | null => {
  if (library === undefined || library === null) return '';
  if (typeof library !== 'object' || Array.isArray(library)) return null;
  const lines: string[] = [];
  for (const [type, label] of Object.entries(TYPES)) {
    const names = (library as Record<string, unknown>)[type];
    if (names === undefined) continue;
    if (!Array.isArray(names) || names.length > MAX_NAMES || names.some(n => typeof n !== 'string' || n.length > MAX_LENGTH)) return null;
    const clean = (names as string[]).map(n => n.replace(/[<>;\s]+/g, ' ').trim()).filter(Boolean);
    if (clean.length) lines.push(`${label}: ${clean.join('; ')}`);
  }
  return lines.join('\n');
};
