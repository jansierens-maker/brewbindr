import { GoogleGenAI } from "@google/genai";
import { finishAi, requireAdmin, startAi } from './_lib/aiQuota.js';
import { logAi, usageOf, withThinking } from './_lib/gemini.js';
import { ATTEMPT_TIMEOUT_MS, buildPrompt, callWithRetry, clientMessage, parseWithReport, validateInput } from './_lib/translate.js';

/**
 * Translation proposals for public library items (#212), for the app admin only.
 * Retries an overloaded model, then the fallback model; each attempt has a time limit.
 * With `debug: true` the answer also carries what happened: attempts, timings, tokens,
 * the prompt and Gemini's raw answer (the admin's own request, public library data only).
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const started = Date.now();
  // As the user, so is_admin() checks their own profile
  const client = await requireAdmin(res, req.headers.authorization?.split(' ')[1]);
  if (!client) return;

  const input = validateInput(req.body);
  if ('error' in input) return res.status(400).json({ error: input.error });
  const debug = req.body?.debug === true;

  // One request counts once, whatever the retries below (#218)
  const call = await startAi(res, client, 'translate-items');
  if (!call) return;
  const authMs = Date.now() - started;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not configured");
    await finishAi(call, { ok: false, error: 'GEMINI_API_KEY is not configured' });
    return res.status(500).json({ error: 'AI service is currently unavailable.' });
  }

  const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
  const prompt = buildPrompt(input.items);
  const geminiStart = Date.now();
  const result = await callWithRetry(call.plan, async model => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const response = await withThinking('translate-items', model,
        { responseMimeType: 'application/json', abortSignal: controller.signal, httpOptions: { timeout: ATTEMPT_TIMEOUT_MS } },
        config => ai.models.generateContent({ model, contents: [{ role: 'user', parts: [{ text: prompt }] }], config }));
      return {
        text: response.text || '',
        finishReason: response.candidates?.[0]?.finishReason,
        usage: usageOf(response),
      };
    } catch (e: any) {
      throw new Error(controller.signal.aborted ? `Timed out after ${ATTEMPT_TIMEOUT_MS / 1000} s` : (e?.message || 'Unknown error'));
    } finally {
      clearTimeout(timer);
    }
  });

  await finishAi(call, { ok: !!result.answer, model: result.model, attempts: result.attempts.length, error: result.error, usage: result.answer?.usage });
  const report = result.answer ? parseWithReport(result.answer.text || '', input.items, result.answer.finishReason) : undefined;
  // Counts only, no content, in the server log
  console.log('translate-items', JSON.stringify({
    items: input.items.length, finishReason: result.answer?.finishReason, parsed: report?.items.length, missing: report?.missingIds.length,
  }));
  logAi({
    endpoint: 'translate-items', ok: !!result.answer, model: result.model, authMs, geminiMs: Date.now() - geminiStart, totalMs: Date.now() - started,
    attempts: result.attempts.map(a => `${a.model}:${a.ok ? 'ok' : 'fail'}:${a.durationMs}ms`), usage: result.answer?.usage,
  });

  const debugInfo = debug ? {
    attempts: result.attempts,
    model: result.model,
    durationMs: Date.now() - geminiStart,
    finishReason: result.answer?.finishReason,
    usage: result.answer?.usage,
    prompt,
    raw: result.answer?.text,
    missingIds: report?.missingIds,
    truncated: report?.truncated,
    jsonError: report?.jsonError,
  } : undefined;

  if (!result.answer || !report) {
    console.error('API Error:', result.error || 'Unknown error occurred');
    return res.status(502).json({ error: clientMessage(result.error || ''), ...(debugInfo ? { debug: debugInfo } : {}) });
  }
  const warning = report.truncated ? 'Gemini cut its answer off: translate fewer items at once.'
    : report.jsonError ? 'Gemini did not answer with valid JSON.'
    : report.missingIds.length ? `${report.missingIds.length} item(s) without a proposal.` : undefined;
  res.status(200).json({ items: report.items, model: result.model, ...(warning ? { warning } : {}), ...(debugInfo ? { debug: debugInfo } : {}) });
}
