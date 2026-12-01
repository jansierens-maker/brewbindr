// Streams Gemini's answer to the app as it is written, so text shows after a second or two
// instead of after the whole answer. Files under api/_lib are not exposed as routes.
//
// Format: one JSON object per line (NDJSON). {"t": "..."} is the next piece of text,
// {"done": true} ends a complete answer, {"error": "..."} ends a failed one.
import { usageOf, type TokenUsage } from './gemini.js';

export const STREAM_CONTENT_TYPE = 'application/x-ndjson; charset=utf-8';

export type StreamLine = { t: string } | { done: true } | { error: string };

export const streamLine = (line: StreamLine) => `${JSON.stringify(line)}\n`;

interface Chunk { text?: string; usageMetadata?: Parameters<typeof usageOf>[0]['usageMetadata'] }

/**
 * Writes the chunks to the response as they come. Never throws: an error halfway is sent
 * as the last line (the status is already 200 by then) and logged with its message only.
 */
export async function pipeText(
  res: any,
  chunks: AsyncIterable<Chunk>,
  errorMessage: string,
  now: () => number = Date.now,
): Promise<{ ok: boolean; firstMs?: number; usage?: TokenUsage; chars: number; error?: string }> {
  const start = now();
  res.status(200);
  res.setHeader('Content-Type', STREAM_CONTENT_TYPE);
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  let firstMs: number | undefined;
  let usage: TokenUsage | undefined;
  let chars = 0;
  try {
    for await (const chunk of chunks) {
      if (chunk.usageMetadata) usage = usageOf(chunk);
      if (!chunk.text) continue;
      firstMs ??= now() - start;
      chars += chunk.text.length;
      res.write(streamLine({ t: chunk.text }));
    }
    res.write(streamLine({ done: true }));
    return { ok: true, firstMs, usage, chars };
  } catch (e) {
    const error = (e as Error)?.message || 'Unknown error occurred';
    console.error('API Error:', error);
    res.write(streamLine({ error: errorMessage }));
    return { ok: false, firstMs, usage, chars, error };
  } finally {
    res.end();
  }
}
