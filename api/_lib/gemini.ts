// Shared by the AI endpoints: how long Gemini may think per task, and a log line per call.
// Files under api/_lib are not exposed as routes.
import { ThinkingLevel } from '@google/genai';
import { findModel, type AiFunction } from './aiModels.js';

/**
 * Without a setting, Gemini 3.5 thinks at its default (high) level, which makes every call
 * slow. Simple tasks (reading a label, judging a colour, translating) need little thinking;
 * recipes and analyses get a little more.
 */
export const THINKING = {
  'read-lot': ThinkingLevel.MINIMAL,
  'estimate-colour': ThinkingLevel.MINIMAL,
  'translate-items': ThinkingLevel.MINIMAL,
  'generate-recipe': ThinkingLevel.LOW,
  'adapt-recipe': ThinkingLevel.LOW,
  'analyze-recipe': ThinkingLevel.LOW,
  'analyze-tasting': ThinkingLevel.LOW,
} as const;

export type AiEndpoint = AiFunction;

/** The model refuses the thinking setting (e.g. a model without that level): worth one more try without it */
export const isThinkingRejected = (message: string) =>
  /\b400\b|INVALID_ARGUMENT/i.test(message) && /thinking/i.test(message);

/**
 * Makes one Gemini call with the endpoint's thinking level. When the model refuses that
 * setting, calls again once without it, so a model change never breaks the feature.
 */
export const withThinking = async <C extends object, R>(
  endpoint: AiEndpoint,
  model: string,
  config: C,
  call: (config: C & { thinkingConfig?: { thinkingLevel: ThinkingLevel } }) => Promise<R>,
): Promise<R> => {
  const wanted = THINKING[endpoint];
  const thinkingLevel = wanted === ThinkingLevel.MINIMAL && findModel(model)?.noMinimalThinking ? ThinkingLevel.LOW : wanted;
  try {
    return await call({ ...config, thinkingConfig: { thinkingLevel } });
  } catch (e) {
    if (!isThinkingRejected((e as Error)?.message || '')) throw e;
    return call(config);
  }
};

export interface TokenUsage { prompt?: number; output?: number; thoughts?: number; total?: number }

/** Token counts from a Gemini response */
export const usageOf = (response: { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number } }): TokenUsage => {
  const u = response.usageMetadata;
  return { prompt: u?.promptTokenCount, output: u?.candidatesTokenCount, thoughts: u?.thoughtsTokenCount, total: u?.totalTokenCount };
};

export interface GoogleInfo { googleMs?: number; tier?: string }

/** How long Google itself says it worked on the answer, and in which service tier (response headers) */
export const googleInfo = (response: { sdkHttpResponse?: { headers?: Record<string, string> } }): GoogleInfo => {
  const headers = response.sdkHttpResponse?.headers;
  const dur = /dur=(\d+)/.exec(headers?.['server-timing'] ?? '')?.[1];
  return { googleMs: dur === undefined ? undefined : Number(dur), tier: headers?.['x-gemini-service-tier'] };
};

export interface AiLogLine extends GoogleInfo {
  endpoint: AiEndpoint;
  ok: boolean;
  model?: string;
  /** Sign-in check and daily limit */
  authMs?: number;
  /** Streaming: until the first piece of text */
  firstMs?: number;
  /** Gemini, all attempts together */
  geminiMs?: number;
  totalMs: number;
  /** Test button: a request to Google without a model at work, so only the connection and the key */
  connectMs?: number;
  attempts?: string[];
  usage?: TokenUsage;
}

/** One line per AI request in the server log: timings and counts only, never content */
export const formatAiLog = (line: AiLogLine) => `ai ${JSON.stringify(line)}`;
export const logAi = (line: AiLogLine) => console.log(formatAiLog(line));

/**
 * For the photo buttons: Gemini sometimes takes 40 s or more for a photo (seen 1 Dec 2026),
 * and the function stops at maxDuration without an answer. So each attempt gets a time limit,
 * after which the fallback model takes over.
 */
export const PHOTO_ATTEMPT_TIMEOUT_MS = 25000;

/**
 * Runs one attempt with a time limit: the call gets an abort signal, and a slow call fails
 * with "Timed out after N s" (which callWithRetry retries on the next model).
 */
export const withTimeout = async <R>(ms: number, call: (signal: AbortSignal) => Promise<R>): Promise<R> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error(`Timed out after ${ms / 1000} s`)); }, ms);
  });
  try {
    return await Promise.race([call(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/** Recipes and analyses: longer answers than a photo, so more time before the fallback model takes over */
export const TEXT_ATTEMPT_TIMEOUT_MS = 60000;
/** Streaming: the first piece of the answer must arrive within this time; after that there is no limit */
export const STREAM_START_TIMEOUT_MS = 45000;
/** The Test button: long, because it is there to measure how slow a model is; nothing takes over */
export const TEST_TIMEOUT_MS = 120000;

/** One attempt for a whole answer: the endpoint's thinking level and a time limit, also passed on to Google */
export const timedCall = <C extends object, R>(
  endpoint: AiEndpoint,
  model: string,
  config: C,
  call: (config: C & { abortSignal: AbortSignal; httpOptions: { timeout: number } }) => Promise<R>,
  ms = TEXT_ATTEMPT_TIMEOUT_MS,
): Promise<R> => withTimeout(ms, signal => withThinking(endpoint, model, { ...config, abortSignal: signal, httpOptions: { timeout: ms } }, call));

/**
 * One attempt for a streamed answer: waits for its first piece, so a model that is slow to start
 * (or fails right away) still hands over to the fallback. No limit goes to Google, because that
 * would also cut off a long answer that is being written.
 */
export const timedStream = <T>(
  endpoint: AiEndpoint,
  model: string,
  open: (config: { abortSignal: AbortSignal }) => Promise<AsyncIterable<T>>,
  ms = STREAM_START_TIMEOUT_MS,
): Promise<AsyncIterable<T>> => withTimeout(ms, async signal => {
  const chunks = (await withThinking(endpoint, model, { abortSignal: signal }, open))[Symbol.asyncIterator]();
  const first = await chunks.next();
  return (async function* () {
    for (let next = first; !next.done; next = await chunks.next()) yield next.value;
  })();
});

export type AiErrorKind = 'timeout' | 'overloaded' | 'gemini' | 'other';

/** The kind of a failed AI call, for the admin overview */
export const errorKind = (message: string): AiErrorKind => {
  if (/timed? ?out|DEADLINE|abort/i.test(message)) return 'timeout';
  if (/\b(503|429)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(message)) return 'overloaded';
  if (/\b(400|403|404|500)\b|INVALID_ARGUMENT|INTERNAL|PERMISSION_DENIED|NOT_FOUND|SAFETY|blocked/i.test(message)) return 'gemini';
  return 'other';
};

/** Gemini's error message without the JSON around it, short (the admin overview keeps 300 characters) */
export const errorText = (message: string) => {
  let text = message;
  try { const parsed = JSON.parse(message); if (parsed?.error?.message) text = parsed.error.message; } catch { /* plain text */ }
  return text.slice(0, 300);
};
