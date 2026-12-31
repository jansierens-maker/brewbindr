import { describe, expect, it, vi } from 'vitest';
import { AI_CONNECTION_CODE, retryOnDrop, whenVisible, withConnectionCode } from '../../services/aiConnection';

const dropped = () => new TypeError('Load failed');
const now = async () => {};

describe('a connection that drops during an AI request', () => {
  it('tries once more and gives that answer', async () => {
    const run = vi.fn().mockRejectedValueOnce(dropped()).mockResolvedValueOnce('recipe');
    await expect(retryOnDrop(run, now)).resolves.toBe('recipe');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('gives a code, not the text of the browser, when it drops again', async () => {
    const run = vi.fn().mockImplementation(async () => { throw dropped(); });
    await expect(retryOnDrop(run, now)).rejects.toMatchObject({ code: AI_CONNECTION_CODE });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a request the server refused', async () => {
    const limit = Object.assign(new Error('limit'), { code: 'AI_DAILY_LIMIT' });
    const run = vi.fn().mockRejectedValue(limit);
    await expect(retryOnDrop(run, now)).rejects.toBe(limit);
    expect(run).toHaveBeenCalledTimes(1);
    await expect(withConnectionCode(run)).rejects.toBe(limit);
  });

  it('waits until the app is on the screen again', async () => {
    let state: DocumentVisibilityState = 'hidden';
    const listeners = new Set<() => void>();
    const doc = {
      get visibilityState() { return state; },
      addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    } as unknown as Document;
    let done = false;
    const wait = whenVisible(doc).then(() => { done = true; });
    listeners.forEach(l => l());
    await Promise.resolve();
    expect(done).toBe(false);
    state = 'visible';
    listeners.forEach(l => l());
    await wait;
    expect(listeners.size).toBe(0);
  });
});
