import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { errorKind, errorText, type AiEndpoint, type TokenUsage } from './gemini.js';
import { planFor, resolveModels, type PlanStep } from './aiModels.js';

// Shared by the AI endpoints. Files under api/_lib are not exposed as routes.

export const AI_LIMIT_CODE = 'AI_DAILY_LIMIT';

type QuotaResult = { allowed: boolean; limit: number; call_id?: number; secret?: string; model?: string | null; fallback_model?: string | null } | null;

/** A started AI request: finish it with finishAi() */
export interface AiCall {
  client: SupabaseClient;
  /** Missing while the database does not have start_ai_call() yet (old schema) */
  id?: number;
  secret?: string;
  started: number;
  /** The models to try, in order: the app admin's choice for this function, else the default */
  plan: PlanStep[];
}

export const userClient = (token: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  // Call as the user so auth.uid() identifies them in the database
  global: { headers: { Authorization: `Bearer ${token}` } },
  auth: { persistSession: false },
});

/** Sends the 429 (daily limit) or 503 (check failed) response; true when the request may go ahead */
const answerQuota = (res: any, data: QuotaResult, error?: { message: string } | null): boolean => {
  if (error || !data) {
    console.error('AI quota check failed:', error?.message || 'No result');
    res.status(503).json({ error: 'AI service is currently unavailable.' });
    return false;
  }
  if (!data.allowed) {
    res.status(429).json({
      error: `Daily AI limit reached (${data.limit} requests per day). Try again tomorrow.`,
      code: AI_LIMIT_CODE,
      limit: data.limit,
    });
    return false;
  }
  return true;
};

/** The database does not know this function, or not with these parameters, yet (the migration waits for approval) */
const missingFunction = (error: { code?: string; message?: string } | null, name: string) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || (error.message || '').includes(name));

const startedCall = (client: SupabaseClient, endpoint: AiEndpoint, data: QuotaResult, started: number): AiCall => ({
  client, id: data?.call_id, secret: data?.secret, started,
  plan: planFor(endpoint, resolveModels(endpoint, data?.model, data?.fallback_model)),
});

/**
 * Counts one AI request against the daily limit and registers the call (start_ai_call).
 * Falls back to consume_ai_quota() on a database without start_ai_call().
 */
const startCall = async (client: SupabaseClient, endpoint: AiEndpoint) => {
  const started = await client.rpc('start_ai_call', { p_endpoint: endpoint });
  if (!missingFunction(started.error, 'start_ai_call')) return started as { data: QuotaResult; error: { message: string } | null };
  return client.rpc('consume_ai_quota') as unknown as Promise<{ data: QuotaResult; error: { message: string } | null }>;
};

/**
 * Counts one AI request for a user who is already checked (e.g. the app admin when translating).
 * Sends the 429 or 503 response itself and returns null; the call when the caller may go ahead.
 * Fails closed: if the check itself fails, no AI request is made.
 */
export async function startAi(res: any, client: SupabaseClient, endpoint: AiEndpoint): Promise<AiCall | null> {
  const started = Date.now();
  const { data, error } = await startCall(client, endpoint);
  if (!answerQuota(res, data, error)) return null;
  return startedCall(client, endpoint, data, started);
}

/**
 * Checks the session and that the user is the app admin. Sends the error response itself
 * (500, 401, 403, 503) and returns null; the client, acting as that user, otherwise.
 */
export async function requireAdmin(res: any, token: string | undefined): Promise<SupabaseClient | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.error('Supabase configuration missing in API handler');
    res.status(500).json({ error: 'Internal configuration error' });
    return null;
  }
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }
  const client = userClient(token);
  // Both at the same time: one Supabase round trip instead of two
  const [auth, admin] = await Promise.all([client.auth.getUser(token), client.rpc('is_admin')]);
  if (auth.error || !auth.data.user) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return null;
  }
  if (admin.error) {
    console.error('Admin check failed:', admin.error.message);
    res.status(503).json({ error: 'Service is currently unavailable.' });
    return null;
  }
  if (!admin.data) {
    res.status(403).json({ error: 'Only the app admin can do this' });
    return null;
  }
  return client;
}

/**
 * Checks the session and counts the request against the daily limit at the same time,
 * so the request waits for one Supabase round trip instead of two. The database only
 * accepts a valid, unexpired token and the quota function counts nothing without a user
 * (auth.uid() is null), so running both together counts no request for a bad token.
 * Sends the error response itself (500, 401, 429, 503) and returns null; the call when the
 * caller may go ahead. Validate the request body before calling this.
 */
export async function authorizeAi(res: any, token: string | undefined, endpoint: AiEndpoint): Promise<AiCall | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.error('Supabase configuration missing in API handler');
    res.status(500).json({ error: 'Internal configuration error' });
    return null;
  }
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }
  const started = Date.now();
  const client = userClient(token);
  const [auth, quota] = await Promise.all([client.auth.getUser(token), startCall(client, endpoint)]);
  if (auth.error || !auth.data.user) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return null;
  }
  if (!answerQuota(res, quota.data, quota.error)) return null;
  return startedCall(client, endpoint, quota.data, started);
}

export interface AiOutcome {
  ok: boolean;
  model?: string;
  attempts?: number;
  /** Tokens of the answer that was used (for the cost estimate) */
  usage?: TokenUsage;
  /** The error when the call failed (Gemini's message or a time limit); only its text is kept */
  error?: string;
}

/**
 * Records how the call ended (for the usage overviews); a failed call is given back to the
 * daily limit (#218). Never throws: the answer to the user does not depend on it.
 */
export async function finishAi(call: AiCall, outcome: AiOutcome): Promise<void> {
  if (call.id === undefined || !call.secret) return;
  try {
    const message = outcome.ok ? undefined : (outcome.error || 'Unknown error');
    const params = {
      p_id: call.id,
      p_secret: call.secret,
      p_status: outcome.ok ? 'ok' : 'failed',
      p_model: outcome.model ?? null,
      p_duration_ms: Date.now() - call.started,
      p_attempts: outcome.attempts ?? null,
      p_error_kind: message ? errorKind(message) : null,
      p_error: message ? errorText(message) : null,
    };
    const { usage } = outcome;
    let { error } = await call.client.rpc('finish_ai_call', usage
      ? { ...params, p_input_tokens: usage.prompt ?? null, p_output_tokens: (usage.output ?? 0) + (usage.thoughts ?? 0) }
      : params);
    // A database without the token columns: record the rest
    if (usage && missingFunction(error, 'finish_ai_call')) ({ error } = await call.client.rpc('finish_ai_call', params));
    if (error) console.error('Finishing the AI call failed:', error.message);
  } catch (e) {
    console.error('Finishing the AI call failed:', (e as Error)?.message || 'Unknown error');
  }
}
