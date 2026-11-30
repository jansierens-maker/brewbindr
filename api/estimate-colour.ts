import { GoogleGenAI, Type } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { consumeAiQuota } from './_lib/aiQuota.js';
import { callWithRetry } from './_lib/translate.js';
import { CLARITY, CONFIDENCE, HEAD_COLOUR, HEAD_TEXTURE, colourPrompt, parseColourEstimate, validateColourRequest } from './_lib/photoColour.js';

// Estimates colour (EBC), clarity and head from a photo of the glass. Signed-in users only;
// counts toward the daily AI limit.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("Supabase configuration missing in API handler");
    return res.status(500).json({ error: 'Internal configuration error' });
  }

  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'Invalid or expired session' });

  const invalid = validateColourRequest(req.body);
  if (invalid) return res.status(400).json({ error: invalid });
  const { image, mime, target_ebc, style } = req.body;

  if (!(await consumeAiQuota(res, token))) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not configured");
    return res.status(500).json({ error: 'AI service is currently unavailable.' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    const result = await callWithRetry(async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType: mime, data: image } },
            { text: colourPrompt(target_ebc, style) },
          ],
        }],
        config: {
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
        },
      });
      return { text: response.text };
    });
    if (!result.answer) {
      console.error("API Error:", result.error || "Unknown error occurred");
      return res.status(503).json({ error: 'AI service is currently unavailable.' });
    }
    const estimate = parseColourEstimate(result.answer.text);
    if (!estimate) return res.status(422).json({ error: 'No beer found in the photo.', code: 'NO_BEER' });
    res.status(200).json(estimate);
  } catch (e: any) {
    console.error("API Error:", e?.message || "Unknown error occurred");
    res.status(500).json({ error: 'An error occurred while estimating the colour. Please try again later.' });
  }
}
