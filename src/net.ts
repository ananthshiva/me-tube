/**
 * Network calls with a time limit. A plain fetch can wait forever on a bad connection, which
 * left the feed's spinner up until the app was restarted.
 */

/** The request never got an answer: no connection, or no reply in time. Nothing reached the server's quota. */
export class NetworkError extends Error {
  constructor(
    message: string,
    readonly timedOut = false,
  ) {
    super(message);
    this.name = 'NetworkError';
  }
}

export const YOUTUBE_TIMEOUT_MS = 20_000;
/** AI replies can take a while (ranking 30 videos), so they get longer. */
export const LLM_TIMEOUT_MS = 60_000;

export interface Fetched<T> {
  res: Response;
  body: T;
}

/**
 * fetch with a timeout that covers reading the body too, not just the headers.
 * `as: 'json'` gives {} for a body that isn't JSON (error pages), so callers can still read the status.
 * Throws NetworkError when the request fails or times out, so callers can tell "offline" from "server said no".
 */
export async function request<T = any>(
  url: string,
  init: RequestInit = {},
  opts: { timeoutMs?: number; as?: 'json' | 'text'; fetchImpl?: typeof fetch } = {},
): Promise<Fetched<T>> {
  const timeoutMs = opts.timeoutMs ?? YOUTUBE_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(url, { ...init, signal: ctrl.signal });
  } catch {
    clearTimeout(timer);
    throw ctrl.signal.aborted
      ? new NetworkError(`No answer after ${Math.round(timeoutMs / 1000)} seconds. Check your internet connection.`, true)
      : new NetworkError("Couldn't connect. Check your internet connection.");
  }
  try {
    const body = opts.as === 'text' ? await res.text() : await res.json().catch(() => ({}));
    return { res, body: body as T };
  } catch {
    throw ctrl.signal.aborted
      ? new NetworkError(`The answer stopped after ${Math.round(timeoutMs / 1000)} seconds. Check your internet connection.`, true)
      : new NetworkError('The connection dropped. Check your internet connection.');
  } finally {
    clearTimeout(timer);
  }
}
