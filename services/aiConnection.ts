// A connection that drops while the AI is working: a tablet or phone cuts it when the user
// switches to another app, and wifi can fall away. The browser then only says "Load failed"
// (Safari and every browser on an iPad) or "Failed to fetch".

export const AI_CONNECTION_CODE = 'AI_CONNECTION';

/** fetch() and reading its answer fail with a TypeError when the connection is gone */
export const isConnectionError = (e: unknown): boolean => (e as Error | undefined)?.name === 'TypeError';

/** Marks a dropped connection with a code, so the screens can show a clear message */
export const withConnectionCode = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    throw Object.assign(new Error('The connection was lost'), { code: AI_CONNECTION_CODE });
  }
};

/** Resolves when the app is on the screen (again) */
export const whenVisible = (doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document): Promise<void> =>
  new Promise(resolve => {
    if (doc.visibilityState !== 'hidden') return resolve();
    const check = () => {
      if (doc.visibilityState === 'hidden') return;
      doc.removeEventListener('visibilitychange', check);
      resolve();
    };
    doc.addEventListener('visibilitychange', check);
  });

/**
 * Runs a request again, once, when the connection dropped; waits for the app to be on the
 * screen first. The server may have answered the first one, so both count for the daily limit.
 */
export const retryOnDrop = async <T>(
  run: () => Promise<T>,
  ready: () => Promise<void> = async () => { await whenVisible(); await new Promise(r => setTimeout(r, 1000)); },
): Promise<T> => {
  try {
    return await run();
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    await ready();
    return withConnectionCode(run);
  }
};
