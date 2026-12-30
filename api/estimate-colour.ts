import { GoogleGenAI, Type } from "@google/genai";
import { authorizeAi, finishAi } from './_lib/aiQuota.js';
import { logAi, PHOTO_ATTEMPT_TIMEOUT_MS, usageOf, withThinking, withTimeout } from './_lib/gemini.js';
import { callWithRetry } from './_lib/translate.js';
import { CLARITY, CONFIDENCE, HEAD_COLOUR, HEAD_TEXTURE, colourPrompt, parseColourEstimate, validateColourRequest } from './_lib/photoColour.js';

// Estimates colour (EBC), clarity and head from a photo of the glass. Signed-in users only;
// counts toward the daily AI limit.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const started = Date.now();
  const invalid = validateColourRequest(req.body);
  if (invalid) return res.status(400).json({ error: invalid });
  const { image, mime, target_ebc, style } = req.body;

  // Sign-in check and daily limit (counted only for valid requests), together
  const call = await authorizeAi(res, req.headers.authorization?.split(' ')[1], 'estimate-colour');
  if (!call) return;
  const authMs = Date.now() - started;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not configured");
    await finishAi(call, { ok: false, error: 'GEMINI_API_KEY is not configured' });
    return res.status(500).json({ error: 'AI service is currently unavailable.' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    const geminiStart = Date.now();
    const result = await callWithRetry(call.plan, async (model) => {
      const response = await withTimeout(PHOTO_ATTEMPT_TIMEOUT_MS, signal => withThinking('estimate-colour', model,
        { ...CONFIG, abortSignal: signal, httpOptions: { timeout: PHOTO_ATTEMPT_TIMEOUT_MS } },
        config => ai.models.generateContent({
        model,
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType: mime, data: image } },
            { text: colourPrompt(target_ebc, style) },
          ],
        }],
        config,
      })));
      return { text: response.text, usage: usageOf(response) };
    });
    logAi({
      endpoint: 'estimate-colour', ok: !!result.answer, model: result.model, authMs, geminiMs: Date.now() - geminiStart, totalMs: Date.now() - started,
      attempts: result.attempts.map(a => `${a.model}:${a.ok ? 'ok' : 'fail'}:${a.durationMs}ms`), usage: result.answer?.usage,
    });
    await finishAi(call, { ok: !!result.answer, model: result.model, attempts: result.attempts.length, error: result.error, usage: result.answer?.usage });
    if (!result.answer) {
      console.error("API Error:", result.error || "Unknown error occurred");
      return res.status(503).json({ error: 'AI service is currently unavailable.' });
    }
    const estimate = parseColourEstimate(result.answer.text);
    if (!estimate) return res.status(422).json({ error: 'No beer found in the photo.', code: 'NO_BEER' });
    res.status(200).json(estimate);
  } catch (e: any) {
    console.error("API Error:", e?.message || "Unknown error occurred");
    await finishAi(call, { ok: false, error: e?.message || 'Unknown error' });
    res.status(500).json({ error: 'An error occurred while estimating the colour. Please try again later.' });
  }
}

/** JSON answer in a fixed shape */
const CONFIG = {
  responseMimeType: "application/json",
  responseSchema: {
    type: Type.OBJECT,
    properties: {
      ebc: { type: Type.NUMBER },
      clarity: { type: Type.STRING, enum: [...CLARITY] },
      head_colour: { type: Type.STRING, enum: [...HEAD_COLOUR] },
      head_texture: { type: Type.STRING, enum: [...HEAD_TEXTURE] },
      confidence: { type: Type.STRING, enum: [...CONFIDENCE] },
    },
    required: ['ebc', 'clarity', 'head_colour', 'head_texture', 'confidence'],
  },
};
