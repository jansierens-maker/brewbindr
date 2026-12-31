// AI usage: shapes the database answers (my_ai_usage, ai_usage_overview, ai_problems) for the screens.
import { supabase } from './supabaseClient';

export const AI_ENDPOINTS = ['generate-recipe', 'adapt-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'] as const;
export type AiEndpointName = typeof AI_ENDPOINTS[number];

/** Translation key per AI function */
export const AI_ENDPOINT_LABEL: Record<AiEndpointName, string> = {
  'generate-recipe': 'ai_fn_generate_recipe',
  'adapt-recipe': 'ai_fn_adapt_recipe',
  'analyze-recipe': 'ai_fn_analyze_recipe',
  'analyze-tasting': 'ai_fn_analyze_tasting',
  'estimate-colour': 'ai_fn_estimate_colour',
  'read-lot': 'ai_fn_read_lot',
  'translate-items': 'ai_fn_translate',
};

export const AI_ENDPOINT_COLOUR: Record<AiEndpointName, string> = {
  'generate-recipe': 'var(--color-accent)',
  'adapt-recipe': 'var(--color-text)',
  'analyze-recipe': 'var(--color-accent-dark)',
  'analyze-tasting': 'var(--color-purple)',
  'estimate-colour': 'var(--color-blue)',
  'read-lot': 'var(--color-green)',
  'translate-items': 'var(--color-text-muted)',
};

export interface MyAiUsage {
  limit: number;
  used_today: number;
  /** Counted requests per day (failed ones given back) */
  days: { day: string; count: number }[];
  /** Calls per day and function, since the calls are recorded */
  calls: { day: string; endpoint: string; ok: number; failed: number }[];
}

export interface AiUsageDay {
  day: string;
  /** Counted requests (from the daily limit) */
  count: number;
  /** Successful calls per function */
  byEndpoint: Partial<Record<AiEndpointName, number>>;
  failed: number;
}

const isEndpoint = (e: string): e is AiEndpointName => (AI_ENDPOINTS as readonly string[]).includes(e);

/** YYYY-MM-DD, n days before the given day */
export const dayBefore = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/**
 * One entry per day for the last `days` days up to today, oldest first. Days before the calls were
 * recorded only have a count; their bar shows as "other" (the part not split per function).
 */
export const usageDays = (usage: MyAiUsage, today: string, days = 30): AiUsageDay[] => {
  const out: AiUsageDay[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = dayBefore(today, i);
    const byEndpoint: AiUsageDay['byEndpoint'] = {};
    let failed = 0;
    for (const c of usage.calls) {
      if (c.day !== day) continue;
      failed += c.failed;
      if (isEndpoint(c.endpoint) && c.ok) byEndpoint[c.endpoint] = (byEndpoint[c.endpoint] ?? 0) + c.ok;
    }
    out.push({ day, count: usage.days.find(d => d.day === day)?.count ?? 0, byEndpoint, failed });
  }
  return out;
};

/** Totals per function over the given days */
export const endpointTotals = (days: AiUsageDay[]) => {
  const totals: Partial<Record<AiEndpointName, number>> = {};
  for (const d of days) for (const [e, n] of Object.entries(d.byEndpoint)) totals[e as AiEndpointName] = (totals[e as AiEndpointName] ?? 0) + (n ?? 0);
  return totals;
};

/** Today as the database counts it (Brussels) */
export const brusselsToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export interface AiUserUsage {
  user_id: string;
  email: string | null;
  display_name: string | null;
  today: number;
  calls: number;
  failed: number;
  by_endpoint: Partial<Record<AiEndpointName, number>>;
}

export interface AiProblem {
  id: number;
  created_at: string;
  endpoint: AiEndpointName;
  email: string | null;
  display_name: string | null;
  /** failed, stopped (never finished) or ok (needed a retry or the lighter model) */
  status: 'failed' | 'stopped' | 'ok';
  model: string | null;
  duration_ms: number | null;
  attempts: number | null;
  error_kind: 'timeout' | 'overloaded' | 'gemini' | 'other' | null;
  error_message: string | null;
}

/** Null when not signed in, or when the database does not have the functions yet */
export const aiUsageService = {
  async mine(days = 30): Promise<MyAiUsage | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('my_ai_usage', { p_days: days });
    return error || !data ? null : (data as MyAiUsage);
  },
  async perUser(days = 30): Promise<AiUserUsage[] | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('ai_usage_overview', { p_days: days });
    return error ? null : ((data ?? []) as AiUserUsage[]);
  },
  async problems(days = 14): Promise<AiProblem[] | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('ai_problems', { p_days: days, p_limit: 100 });
    return error ? null : ((data ?? []) as AiProblem[]);
  },
};
