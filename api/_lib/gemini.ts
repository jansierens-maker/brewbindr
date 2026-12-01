// Shared by the AI endpoints: how long Gemini may think per task, and a log line per call.
// Files under api/_lib are not exposed as routes.
import { ThinkingLevel } from '@google/genai';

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
  'analyze-recipe': ThinkingLevel.LOW,
  'analyze-tasting': ThinkingLevel.LOW,
} as const;

export type AiEndpoint = keyof typeof THINKING;

/** The model refuses the thinking setting (e.g. a model without that level): worth one more try without it */
export const isThinkingRejected = (message: string) =>
  /\b400\b|INVALID_ARGUMENT/i.test(message) && /thinking/i.test(message);

/**
 * Makes one Gemini call with the endpoint's thinking level. When the model refuses that
 * setting, calls again once without it, so a model change never breaks the feature.
 */
export const withThinking = async <C extends object, R>(
  endpoint: AiEndpoint,
  config: C,
  call: (config: C & { thinkingConfig?: { thinkingLevel: ThinkingLevel } }) => Promise<R>,
): Promise<R> => {
  try {
    return await call({ ...config, thinkingConfig: { thinkingLevel: THINKING[endpoint] } });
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

export interface AiLogLine {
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
  attempts?: string[];
  usage?: TokenUsage;
}

/** One line per AI request in the server log: timings and counts only, never content */
export const formatAiLog = (line: AiLogLine) => `ai ${JSON.stringify(line)}`;
export const logAi = (line: AiLogLine) => console.log(formatAiLog(line));

/**
 * For the photo buttons: Gemini sometimes takes 40 s or more for a photo (seen 1 Dec 2026),
 * and the function stops at maxDuration without an answer. So each attempt gets a time
 * limit. Reading a label or judging a colour is simple work: the lighter, faster model goes
 * first (Jan, 1 Dec 2026), the full model only when it is slow or overloaded.
 */
export const PHOTO_ATTEMPT_TIMEOUT_MS = 25000;
export const PHOTO_PLAN: { model: string; waitMs: number }[] = [
  { model: 'gemini-3.5-flash-lite', waitMs: 0 },
  { model: 'gemini-3.5-flash', waitMs: 0 },
];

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
