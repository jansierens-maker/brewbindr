import { createClient } from '@supabase/supabase-js';

// Shared by the AI endpoints. Files under api/_lib are not exposed as routes.

export const AI_LIMIT_CODE = 'AI_DAILY_LIMIT';

type QuotaResult = { allowed: boolean; limit: number } | null;

const userClient = (token: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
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

/**
 * Counts one AI request for the signed-in user and reports whether it is allowed.
 * Sends a 429 (daily limit) or 503 (check failed) response itself and returns
 * false; returns true when the caller may go ahead.
 * Fails closed: if the check itself fails, no AI request is made.
 */
export async function consumeAiQuota(res: any, token: string): Promise<boolean> {
  const { data, error } = await userClient(token).rpc('consume_ai_quota');
  return answerQuota(res, data, error);
}

/**
 * Checks the session and counts the request against the daily limit at the same time,
 * so the request waits for one Supabase round trip instead of two. The database only
 * accepts a valid, unexpired token and the quota function counts nothing without a user
 * (auth.uid() is null), so running both together counts no request for a bad token.
 * Sends the error response itself (500, 401, 429, 503) and returns false; true when the
 * caller may go ahead. Validate the request body before calling this.
 */
export async function authorizeAi(res: any, token: string | undefined): Promise<boolean> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.error('Supabase configuration missing in API handler');
    res.status(500).json({ error: 'Internal configuration error' });
    return false;
  }
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return false;
  }
  const client = userClient(token);
  const [auth, quota] = await Promise.all([client.auth.getUser(token), client.rpc('consume_ai_quota')]);
  if (auth.error || !auth.data.user) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return false;
  }
  return answerQuota(res, quota.data, quota.error);
}
