import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThinkingLevel } from '@google/genai';
import { THINKING, formatAiLog, googleInfo, isThinkingRejected, usageOf, withThinking } from '../../api/_lib/gemini';

const supabase = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser: supabase.getUser }, rpc: supabase.rpc }),
}));

const fakeRes = () => {
  const res: any = { statusCode: 0, body: undefined };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: unknown) => { res.body = b; return res; };
  return res;
};

describe('thinking level per AI task', () => {
  it('thinks little on simple tasks and a bit more on recipes and analyses', () => {
    expect(THINKING['read-lot']).toBe(ThinkingLevel.MINIMAL);
    expect(THINKING['estimate-colour']).toBe(ThinkingLevel.MINIMAL);
    expect(THINKING['translate-items']).toBe(ThinkingLevel.MINIMAL);
    expect(THINKING['generate-recipe']).toBe(ThinkingLevel.LOW);
    expect(THINKING['analyze-recipe']).toBe(ThinkingLevel.LOW);
    expect(THINKING['analyze-tasting']).toBe(ThinkingLevel.LOW);
  });

  it('sends the level along with the rest of the config', async () => {
    const call = vi.fn(async (c: object) => c);
    const sent = await withThinking('read-lot', 'gemini-3.5-flash-lite', { responseMimeType: 'application/json' }, call);
    expect(sent).toEqual({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('uses the level above for a model without the lowest one', async () => {
    const sent = await withThinking('read-lot', 'gemini-3.8-flash', {}, async c => c);
    expect(sent).toEqual({ thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } });
  });

  it('tries once more without the level when the model refuses it', async () => {
    const refused = '{"error":{"code":400,"message":"Thinking level MINIMAL is not supported for this model.","status":"INVALID_ARGUMENT"}}';
    const seen: object[] = [];
    const r = await withThinking('read-lot', 'gemini-3.5-flash-lite', { a: 1 }, async c => { seen.push(c); if (seen.length === 1) throw new Error(refused); return 'ok'; });
    expect(r).toBe('ok');
    expect(seen[1]).toEqual({ a: 1 });
  });

  it('passes other errors on (retries are decided elsewhere)', async () => {
    const busy = '{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}';
    const call = vi.fn(async () => { throw new Error(busy); });
    await expect(withThinking('analyze-recipe', 'gemini-3.8-flash', {}, call)).rejects.toThrow('high demand');
    expect(call).toHaveBeenCalledTimes(1);
    expect(isThinkingRejected('{"error":{"code":400,"message":"Invalid argument"}}')).toBe(false);
  });

  it('reads the time and tier that Google reports', () => {
    expect(googleInfo({ sdkHttpResponse: { headers: { 'server-timing': 'gfet4t7; dur=18650', 'x-gemini-service-tier': 'standard' } } }))
      .toEqual({ googleMs: 18650, tier: 'standard' });
    expect(googleInfo({})).toEqual({});
  });

  it('logs timings and token counts only', () => {
    const usage = usageOf({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, thoughtsTokenCount: 5, totalTokenCount: 35 } });
    expect(usage).toEqual({ prompt: 10, output: 20, thoughts: 5, total: 35 });
    expect(formatAiLog({ endpoint: 'read-lot', ok: true, model: 'm', authMs: 80, geminiMs: 900, totalMs: 990, usage }))
      .toBe('ai {"endpoint":"read-lot","ok":true,"model":"m","authMs":80,"geminiMs":900,"totalMs":990,"usage":{"prompt":10,"output":20,"thoughts":5,"total":35}}');
  });
});

describe('sign-in check and daily limit together', () => {
  beforeEach(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    supabase.getUser.mockReset();
    supabase.rpc.mockReset();
  });

  it('starts both at the same time and lets a valid request through', async () => {
    const { authorizeAi } = await import('../../api/_lib/aiQuota');
    let pending = 0, most = 0;
    const track = <T,>(v: T) => { pending++; most = Math.max(most, pending); return new Promise<T>(r => setTimeout(() => { pending--; r(v); }, 5)); };
    supabase.getUser.mockImplementation(() => track({ data: { user: { id: 'u1' } }, error: null }));
    supabase.rpc.mockImplementation(() => track({ data: { allowed: true, limit: 10, call_id: 7, secret: 's' }, error: null }));
    const res = fakeRes();
    expect(await authorizeAi(res, 'tok', 'read-lot')).toMatchObject({ id: 7, secret: 's' });
    expect(most).toBe(2);
    expect(supabase.rpc).toHaveBeenCalledWith('start_ai_call', { p_endpoint: 'read-lot' });
  });

  it('answers 401 without a token or for an invalid session, 429 at the limit, 503 when the check fails', async () => {
    const { authorizeAi, AI_LIMIT_CODE } = await import('../../api/_lib/aiQuota');
    let res = fakeRes();
    expect(await authorizeAi(res, undefined, 'read-lot')).toBeNull();
    expect(res.statusCode).toBe(401);
    expect(supabase.rpc).not.toHaveBeenCalled();

    supabase.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'JWT expired' } });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok', 'read-lot')).toBeNull();
    expect(res.statusCode).toBe(401);

    supabase.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    supabase.rpc.mockResolvedValue({ data: { allowed: false, limit: 10 }, error: null });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok', 'read-lot')).toBeNull();
    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe(AI_LIMIT_CODE);

    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok', 'read-lot')).toBeNull();
    expect(res.statusCode).toBe(503);
  });
});

describe('AI calls are recorded (usage overview, #218)', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    supabase.getUser.mockReset();
    supabase.rpc.mockReset();
  });

  it('falls back to the old daily limit while the database lacks start_ai_call', async () => {
    const { authorizeAi } = await import('../../api/_lib/aiQuota');
    supabase.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    supabase.rpc.mockImplementation(async (name: string) => name === 'start_ai_call'
      ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.start_ai_call' } }
      : { data: { allowed: true, limit: 10 }, error: null });
    const call = await authorizeAi(fakeRes(), 'tok', 'generate-recipe');
    expect(call).not.toBeNull();
    expect(call!.id).toBeUndefined();
    expect(supabase.rpc).toHaveBeenLastCalledWith('consume_ai_quota');
  });

  it('records how a call ended, with the kind of error and its message only', async () => {
    const { finishAi, userClient } = await import('../../api/_lib/aiQuota');
    supabase.rpc.mockResolvedValue({ data: true, error: null });
    const client = userClient('tok');
    await finishAi({ client, id: 7, secret: 's', started: Date.now(), plan: [] }, {
      ok: false, model: 'gemini-3.5-flash-lite', attempts: 2,
      error: '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}',
    });
    expect(supabase.rpc).toHaveBeenCalledWith('finish_ai_call', expect.objectContaining({
      p_id: 7, p_secret: 's', p_status: 'failed', p_model: 'gemini-3.5-flash-lite', p_attempts: 2,
      p_error_kind: 'overloaded', p_error: 'This model is currently experiencing high demand.',
    }));
    supabase.rpc.mockClear();
    await finishAi({ client, started: Date.now(), plan: [] }, { ok: true });
    expect(supabase.rpc).not.toHaveBeenCalled();
    supabase.rpc.mockRejectedValue(new Error('network'));
    await expect(finishAi({ client, id: 8, secret: 's', started: Date.now(), plan: [] }, { ok: true })).resolves.toBeUndefined();
  });

  it('sorts errors into timeout, overloaded, Gemini error and other', async () => {
    const { errorKind } = await import('../../api/_lib/gemini');
    expect(errorKind('Timed out after 25 s')).toBe('timeout');
    expect(errorKind('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')).toBe('overloaded');
    expect(errorKind('{"error":{"code":400,"status":"INVALID_ARGUMENT"}}')).toBe('gemini');
    expect(errorKind('fetch failed')).toBe('other');
  });
});

describe('photo calls: a time limit per attempt, then the lighter model', () => {
  it('gives up a slow attempt and aborts it', async () => {
    const { withTimeout } = await import('../../api/_lib/gemini');
    let aborted = false;
    await expect(withTimeout(20, signal => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); })))
      .rejects.toThrow('Timed out after 0.02 s');
    expect(aborted).toBe(true);
    expect(await withTimeout(1000, async () => 'ok')).toBe('ok');
  });

  it('starts with the lighter model and moves on to the full one straight after a timeout', async () => {
    const { DEFAULT_MODELS, planFor } = await import('../../api/_lib/aiModels');
    const { callWithRetry } = await import('../../api/_lib/translate');
    const seen: string[] = [];
    const r = await callWithRetry(planFor('read-lot', DEFAULT_MODELS['read-lot']), async m => { seen.push(m); if (seen.length === 1) throw new Error('Timed out after 25 s'); return { text: '{}' }; },
      async () => {});
    expect(seen).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    expect(r.model).toBe('gemini-3.8-flash');
  });
});
