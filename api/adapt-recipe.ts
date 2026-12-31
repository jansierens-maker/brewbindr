
import { GoogleGenAI } from "@google/genai";
import { authorizeAi, finishAi } from './_lib/aiQuota.js';
import { googleInfo, logAi, timedCall, usageOf } from './_lib/gemini.js';
import { callWithRetry } from './_lib/translate.js';
import { parseRecipeAnswer } from './_lib/recipeAnswer.js';
import { ADAPT_SCHEMA, LANGUAGES, MAX_QUESTION, MAX_RECIPE, adaptPrompt } from './_lib/adaptRecipe.js';
import { libraryText } from './_lib/libraryNames.js';

const ERROR_MESSAGE = 'An error occurred while adapting the recipe. Please try again later.';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const started = Date.now();
  const { recipe, question, library, stock, lang } = req.body || {};

  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) {
    return res.status(400).json({ error: 'Invalid recipe: Recipe data must be a valid object.' });
  }
  const recipeText = JSON.stringify(recipe);
  if (recipeText.length > MAX_RECIPE) {
    return res.status(400).json({ error: 'Invalid recipe: Recipe data is too large.' });
  }
  if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION) {
    return res.status(400).json({ error: `Invalid question: it must be a text of at most ${MAX_QUESTION} characters.` });
  }
  const names = libraryText(library);
  const inStock = libraryText(stock);
  if (names === null || inStock === null) {
    return res.status(400).json({ error: 'Invalid library: too many names, or names that are too long.' });
  }

  // Sign-in check and daily limit per user (counted only for valid requests), together
  const call = await authorizeAi(res, req.headers.authorization?.split(' ')[1], 'adapt-recipe');
  if (!call) return;
  const authMs = Date.now() - started;

  // The details go to the log and the admin overview; the user gets a general message
  const fail = async (error = 'Unknown error occurred', model?: string, attempts?: number) => {
    console.error("API Error:", error);
    logAi({ endpoint: 'adapt-recipe', ok: false, model, totalMs: Date.now() - started });
    await finishAi(call, { ok: false, model, attempts, error });
    res.status(500).json({ error: ERROR_MESSAGE });
  };

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("GEMINI_API_KEY is not configured");
      await finishAi(call, { ok: false, error: 'GEMINI_API_KEY is not configured' });
      return res.status(500).json({ error: 'AI service is currently unavailable.' });
    }

    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    const geminiStart = Date.now();
    const contents = [{
      role: 'user',
      parts: [{ text: adaptPrompt({ recipe: recipeText, question, language: typeof lang === 'string' && Object.hasOwn(LANGUAGES, lang) ? LANGUAGES[lang] : LANGUAGES.en, library: names, stock: inStock }) }],
    }];
    const result = await callWithRetry(call.plan, model => timedCall('adapt-recipe', model, {
      responseMimeType: "application/json",
      responseSchema: ADAPT_SCHEMA,
    }, config => ai.models.generateContent({ model, contents, config })));
    if (!result.answer) return await fail(result.error, result.model, result.attempts.length);
    // The schema asks for this shape; check it, whichever model answered
    const proposal = parseRecipeAnswer(ADAPT_SCHEMA, result.answer.text);
    if (!proposal) return await fail('The answer is not a usable proposal', result.model, result.attempts.length);

    const usage = usageOf(result.answer);
    await finishAi(call, { ok: true, model: result.model, attempts: result.attempts.length, usage });
    logAi({ endpoint: 'adapt-recipe', ok: true, model: result.model, authMs, geminiMs: Date.now() - geminiStart, totalMs: Date.now() - started, usage, ...googleInfo(result.answer), attempts: result.attempts.map(a => `${a.model}:${a.ok ? 'ok' : 'fail'}:${a.durationMs}ms`) });
    res.status(200).json(proposal);
  } catch (error: any) {
    await fail(error?.message);
  }
}
