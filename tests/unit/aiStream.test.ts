import { describe, expect, it } from 'vitest';
import { pipeText, streamLine } from '../../api/_lib/aiStream';
import { readAiText, takeLines } from '../../services/aiStream';

const fakeRes = () => {
  const res: any = { statusCode: 0, headers: {} as Record<string, string>, body: '', ended: false };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  res.write = (s: string) => { res.body += s; };
  res.end = () => { res.ended = true; };
  return res;
};

async function* chunks(list: { text?: string; usageMetadata?: object }[], failAfter?: number) {
  for (const [i, c] of list.entries()) {
    if (i === failAfter) throw new Error('boom');
    yield c;
  }
}

const streamed = (body: string, splitAt: number[] = []) => {
  const enc = new TextEncoder();
  const cuts = [0, ...splitAt, body.length];
  return new Response(new ReadableStream({
    start(c) { for (let i = 0; i < cuts.length - 1; i++) c.enqueue(enc.encode(body.slice(cuts[i], cuts[i + 1]))); c.close(); },
  }), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
};

describe('streaming an AI answer (server)', () => {
  it('writes every piece as a line and ends with done', async () => {
    const res = fakeRes();
    const r = await pipeText(res, chunks([{ text: 'Hel' }, { text: 'lo' }, { usageMetadata: { totalTokenCount: 9 } }]), 'failed');
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toContain('ndjson');
    expect(res.body).toBe('{"t":"Hel"}\n{"t":"lo"}\n{"done":true}\n');
    expect(res.ended).toBe(true);
    expect(r).toMatchObject({ ok: true, chars: 5, usage: { total: 9 } });
  });

  it('ends with an error line when Gemini stops halfway', async () => {
    const res = fakeRes();
    const r = await pipeText(res, chunks([{ text: 'Hel' }, { text: 'lo' }], 1), 'failed');
    expect(res.body).toBe('{"t":"Hel"}\n{"error":"failed"}\n');
    expect(res.ended).toBe(true);
    expect(r.ok).toBe(false);
  });
});

describe('reading a streamed AI answer (app)', () => {
  it('takes complete lines and keeps the rest', () => {
    expect(takeLines('{"t":"a"}\n{"t":"b"}\n{"do')).toEqual({ pieces: ['a', 'b'], done: false, error: undefined, rest: '{"do' });
    expect(takeLines('{"done":true}\n').done).toBe(true);
    expect(takeLines('{"error":"x"}\n').error).toBe('x');
  });

  it('shows the text as it comes, also when a line or a character is split', async () => {
    const body = streamLine({ t: 'Mout' }) + streamLine({ t: ' en hop – één' }) + streamLine({ done: true });
    const seen: string[] = [];
    const text = await readAiText(streamed(body, [5, 20, body.length - 3]), t => seen.push(t));
    expect(text).toBe('Mout en hop – één');
    expect(seen).toEqual(['Mout', 'Mout en hop – één']);
  });

  it('fails on an error line or a cut-off answer, and still reads a plain JSON answer', async () => {
    await expect(readAiText(streamed(streamLine({ t: 'a' }) + streamLine({ error: 'Overloaded' })))).rejects.toThrow('Overloaded');
    await expect(readAiText(streamed(streamLine({ t: 'a' })))).rejects.toThrow(/cut off/);
    const plain = new Response(JSON.stringify({ text: 'Klaar' }), { headers: { 'Content-Type': 'application/json' } });
    expect(await readAiText(plain)).toBe('Klaar');
  });
});
