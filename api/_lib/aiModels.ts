// The AI models the app may use, and the model per AI function. Shared by the API and the
// "AI models" screen under Beheer, so it imports nothing. Files under api/_lib are not routes.
//
// Only models in this list are ever called: the app admin picks from it, and the server falls
// back to the defaults below when a stored choice is not in it (any more). Adding a model means
// testing it for the functions it is listed for.

export const AI_FUNCTIONS = ['generate-recipe', 'adapt-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'] as const;
export type AiFunction = typeof AI_FUNCTIONS[number];

export interface AiModel {
  id: string;
  name: string;
  provider: 'google';
  /** List price in US dollars per million tokens (Google's standard paid tier, from 1 January 2027) */
  inputPrice: number;
  outputPrice: number;
  /** Refuses the lowest thinking level: gets the one above it */
  noMinimalThinking?: boolean;
}

export const AI_MODELS: readonly AiModel[] = [
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', provider: 'google', inputPrice: 1.5, outputPrice: 7.5, noMinimalThinking: true },
  { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', provider: 'google', inputPrice: 1.5, outputPrice: 7.5 },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', provider: 'google', inputPrice: 0.3, outputPrice: 2.5 },
];

export interface ModelChoice {
  model: string;
  /** Tried when the first model is overloaded, too slow or gone; none: the call just fails */
  fallback?: string;
}

const FULL: ModelChoice = { model: 'gemini-3.8-flash', fallback: 'gemini-3.5-flash-lite' };
/** Photos: reading a label or judging a colour is simple work, so the lighter, faster model goes first */
const LIGHT: ModelChoice = { model: 'gemini-3.5-flash-lite', fallback: 'gemini-3.8-flash' };

export const DEFAULT_MODELS: Record<AiFunction, ModelChoice> = {
  'generate-recipe': FULL,
  'adapt-recipe': FULL,
  'analyze-recipe': FULL,
  'analyze-tasting': FULL,
  'estimate-colour': LIGHT,
  'read-lot': LIGHT,
  'translate-items': FULL,
};

export const findModel = (id: unknown): AiModel | undefined => AI_MODELS.find(m => m.id === id);
export const isAiFunction = (value: unknown): value is AiFunction => (AI_FUNCTIONS as readonly unknown[]).includes(value);

/** The stored choice when its model is in the list, else the default */
export const resolveModels = (fn: AiFunction, model?: string | null, fallback?: string | null): ModelChoice => {
  if (!findModel(model)) return DEFAULT_MODELS[fn];
  return { model: model!, ...(findModel(fallback) && fallback !== model ? { fallback: fallback! } : {}) };
};

export interface PlanStep { model: string; waitMs: number }

/**
 * The attempts for one request. Translating runs in the background of the admin's work, so it
 * waits out a busy model first; elsewhere somebody is waiting, so the fallback goes right away.
 */
export const planFor = (fn: AiFunction, { model, fallback }: ModelChoice): PlanStep[] => [
  { model, waitMs: 0 },
  ...(fn === 'translate-items' ? [{ model, waitMs: 2000 }] : []),
  ...(fallback ? [{ model: fallback, waitMs: fn === 'translate-items' ? 5000 : 0 }] : []),
];

/** Estimated cost in US dollars; undefined for a model that is not in the list */
export const estimateCost = (modelId: string | null, inputTokens: number, outputTokens: number): number | undefined => {
  const m = findModel(modelId);
  return m && (inputTokens * m.inputPrice + outputTokens * m.outputPrice) / 1e6;
};
