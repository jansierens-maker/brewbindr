// Reads a streamed AI answer (one JSON object per line, see api/_lib/aiStream.ts).

/** Takes the complete lines off a buffer; returns the text pieces, how it ended, and the rest */
export const takeLines = (buffer: string): { pieces: string[]; done: boolean; error?: string; rest: string } => {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  const pieces: string[] = [];
  let done = false;
  let error: string | undefined;
  for (const line of parts) {
    if (!line.trim()) continue;
    let msg: { t?: unknown; done?: unknown; error?: unknown };
    try { msg = JSON.parse(line); } catch { continue; }
    if (typeof msg.t === 'string') pieces.push(msg.t);
    else if (msg.done === true) done = true;
    else if (typeof msg.error === 'string') error = msg.error;
  }
  return { pieces, done, error, rest };
};

/**
 * Reads the answer and calls onText with all text so far after every piece.
 * Accepts a plain JSON answer ({ text }) too. Throws when the answer ends with an error
 * or stops before it is complete.
 */
export const readAiText = async (response: Response, onText?: (text: string) => void): Promise<string> => {
  if (!(response.headers.get('Content-Type') || '').includes('ndjson') || !response.body) {
    const data = await response.json();
    const text = data.text || '';
    onText?.(text);
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  for (;;) {
    const { value, done: ended } = await reader.read();
    buffer += ended ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
    const got = takeLines(buffer);
    buffer = got.rest;
    if (got.pieces.length) {
      text += got.pieces.join('');
      onText?.(text);
    }
    if (got.error) throw new Error(got.error);
    if (got.done) return text;
    if (ended) throw new Error('The answer was cut off. Please try again.');
  }
};
