// The AI model per function (app admin, Beheer): settings, a test call and the estimated cost.
import { AI_FUNCTIONS, DEFAULT_MODELS, estimateCost, resolveModels, type AiFunction, type ModelChoice } from '../api/_lib/aiModels';
import { supabase } from './supabaseClient';

export type ModelSettings = Record<AiFunction, ModelChoice>;

export interface ModelUsage {
  /** First day of the month, YYYY-MM-DD */
  month: string;
  endpoint: string;
  model: string | null;
  calls: number;
  input_tokens: number;
  output_tokens: number;
}

export interface ModelTest { ok: boolean; durationMs?: number; error?: string; /** The model gave no answer in time */ timedOut?: boolean }

/** Every function with its stored choice, or the default */
export const settingsFromRows = (rows: { endpoint: string; model: string; fallback_model: string | null }[]): ModelSettings =>
  Object.fromEntries(AI_FUNCTIONS.map(fn => {
    const row = rows.find(r => r.endpoint === fn);
    return [fn, row ? resolveModels(fn, row.model, row.fallback_model) : DEFAULT_MODELS[fn]];
  })) as ModelSettings;

export const sameChoice = (a: ModelChoice, b: ModelChoice) => a.model === b.model && a.fallback === b.fallback;

/** Estimated dollars per function and in total for one month (YYYY-MM) */
export const monthCost = (usage: ModelUsage[], month: string) => {
  const perFunction: Partial<Record<string, number>> = {};
  let total = 0;
  let calls = 0;
  for (const u of usage) {
    if (!u.month.startsWith(month)) continue;
    const cost = estimateCost(u.model, u.input_tokens, u.output_tokens) ?? 0;
    perFunction[u.endpoint] = (perFunction[u.endpoint] ?? 0) + cost;
    total += cost;
    calls += u.calls;
  }
  return { perFunction, total, calls };
};

export const aiModelService = {
  /** Null when the database does not have the table yet */
  async load(): Promise<ModelSettings | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.from('ai_function_settings').select('endpoint, model, fallback_model');
    return error ? null : settingsFromRows(data ?? []);
  },
  async save(settings: ModelSettings, functions: AiFunction[]): Promise<boolean> {
    if (!supabase) return false;
    const updated_at = new Date().toISOString();
    const { error } = await supabase.from('ai_function_settings')
      .upsert(functions.map(fn => ({ endpoint: fn, model: settings[fn].model, fallback_model: settings[fn].fallback ?? null, updated_at })));
    if (error) console.error('Saving the AI models failed:', error.message);
    return !error;
  },
  async usage(): Promise<ModelUsage[]> {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('ai_model_usage');
    return error ? [] : ((data ?? []) as ModelUsage[]);
  },
  async test(endpoint: AiFunction, model: string): Promise<ModelTest> {
    try {
      const session = (await supabase?.auth.getSession())?.data.session;
      const response = await fetch('/api/test-ai-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ endpoint, model }),
      });
      const body = await response.json().catch(() => ({}));
      return response.ok ? body : { ok: false, error: body.error };
    } catch (e) {
      return { ok: false, error: (e as Error)?.message };
    }
  },
};
