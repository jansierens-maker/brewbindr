import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThinkingLevel } from '@google/genai';
import { THINKING, formatAiLog, isThinkingRejected, usageOf, withThinking } from '../../api/_lib/gemini';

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
    const sent = await withThinking('read-lot', { responseMimeType: 'application/json' }, call);
    expect(sent).toEqual({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('tries once more without the level when the model refuses it', async () => {
    const refused = '{"error":{"code":400,"message":"Thinking level MINIMAL is not supported for this model.","status":"INVALID_ARGUMENT"}}';
    const seen: object[] = [];
    const r = await withThinking('read-lot', { a: 1 }, async c => { seen.push(c); if (seen.length === 1) throw new Error(refused); return 'ok'; });
    expect(r).toBe('ok');
    expect(seen[1]).toEqual({ a: 1 });
  });

  it('passes other errors on (retries are decided elsewhere)', async () => {
    const busy = '{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}';
    const call = vi.fn(async () => { throw new Error(busy); });
    await expect(withThinking('analyze-recipe', {}, call)).rejects.toThrow('high demand');
    expect(call).toHaveBeenCalledTimes(1);
    expect(isThinkingRejected('{"error":{"code":400,"message":"Invalid argument"}}')).toBe(false);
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
    supabase.rpc.mockImplementation(() => track({ data: { allowed: true, limit: 10 }, error: null }));
    const res = fakeRes();
    expect(await authorizeAi(res, 'tok')).toBe(true);
    expect(most).toBe(2);
    expect(supabase.rpc).toHaveBeenCalledWith('consume_ai_quota');
  });

  it('answers 401 without a token or for an invalid session, 429 at the limit, 503 when the check fails', async () => {
    const { authorizeAi, AI_LIMIT_CODE } = await import('../../api/_lib/aiQuota');
    let res = fakeRes();
    expect(await authorizeAi(res, undefined)).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(supabase.rpc).not.toHaveBeenCalled();

    supabase.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'JWT expired' } });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok')).toBe(false);
    expect(res.statusCode).toBe(401);

    supabase.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    supabase.rpc.mockResolvedValue({ data: { allowed: false, limit: 10 }, error: null });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok')).toBe(false);
    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe(AI_LIMIT_CODE);

    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    res = fakeRes();
    expect(await authorizeAi(res, 'tok')).toBe(false);
    expect(res.statusCode).toBe(503);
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

  it('moves on to the lighter model straight after a timeout', async () => {
    const { PHOTO_PLAN } = await import('../../api/_lib/gemini');
    const { callWithRetry } = await import('../../api/_lib/translate');
    const seen: string[] = [];
    const r = await callWithRetry(async m => { seen.push(m); if (seen.length === 1) throw new Error('Timed out after 25 s'); return { text: '{}' }; },
      async () => {}, Date.now, PHOTO_PLAN);
    expect(seen).toEqual(['gemini-3.5-flash', 'gemini-3.5-flash-lite']);
    expect(r.model).toBe('gemini-3.5-flash-lite');
  });
});
