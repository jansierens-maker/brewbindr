import { GoogleGenAI } from '@google/genai';
import { finishAi, requireAdmin, startAi } from './_lib/aiQuota.js';
import { errorKind, errorText, googleInfo, PHOTO_ATTEMPT_TIMEOUT_MS, logAi, usageOf, withThinking, withTimeout } from './_lib/gemini.js';
import { findModel, isAiFunction } from './_lib/aiModels.js';

// "Test" on the AI models screen (app admin only): one tiny call to a model, with the settings of
// an AI function. Tells whether the key and the model work, not how good the answers are.
// Counts toward the daily limit of the admin, as that function.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  const { endpoint, model } = req.body || {};
  if (!isAiFunction(endpoint) || !findModel(model)) return res.status(400).json({ error: 'Unknown AI function or model' });

  const client = await requireAdmin(res, req.headers.authorization?.split(' ')[1]);
  if (!client) return;
  const call = await startAi(res, client, endpoint);
  if (!call) return;

  const started = Date.now();
  let connectMs: number | undefined;
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    // At the same time: looks the model up without using it. Fast here and slow below means that
    // the model is slow, not the connection. Its own result does not matter.
    void ai.models.get({ model, config: { httpOptions: { timeout: PHOTO_ATTEMPT_TIMEOUT_MS } } })
      .then(() => { connectMs = Date.now() - started; }, () => {});
    const response = await withTimeout(PHOTO_ATTEMPT_TIMEOUT_MS, signal => withThinking(endpoint, model,
      { responseMimeType: 'application/json', abortSignal: signal, httpOptions: { timeout: PHOTO_ATTEMPT_TIMEOUT_MS } },
      config => ai.models.generateContent({ model, contents: [{ role: 'user', parts: [{ text: 'Answer with the JSON object {"ok": true}.' }] }], config })));
    JSON.parse(response.text || '');
    const durationMs = Date.now() - started;
    const usage = usageOf(response);
    await finishAi(call, { ok: true, model, attempts: 1, usage });
    logAi({ endpoint, ok: true, model, totalMs: durationMs, connectMs, usage, ...googleInfo(response) });
    res.status(200).json({ ok: true, durationMs });
  } catch (e: any) {
    const error = e?.message || 'Unknown error';
    console.error('API Error:', error);
    logAi({ endpoint, ok: false, model, totalMs: Date.now() - started, connectMs });
    await finishAi(call, { ok: false, model, attempts: 1, error });
    // The app admin may see what went wrong
    res.status(200).json({ ok: false, durationMs: Date.now() - started, error: errorText(error), timedOut: errorKind(error) === 'timeout' });
  }
}
