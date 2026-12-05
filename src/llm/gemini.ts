import { LLM_TIMEOUT_MS, NetworkError, request } from '../net';
import { LLMError, LLMProvider, LLMRequest } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Tried in order after the chosen model when it is overloaded, rate limited or unavailable. */
export const GEMINI_FALLBACKS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];

const ATTEMPTS_PER_MODEL = 3;
const MAX_WAIT_MS = 20_000;
/** After a model gives up, skip it for this long so every call doesn't wait on it again. */
const COOLDOWN_MS = 5 * 60_000;
const cooldownUntil: Record<string, number> = {};

type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Status codes worth retrying: 429 rate limit, 500/503/504 overloaded or flaky. */
const isRetryable = (status: number) => status === 429 || status >= 500;

/** Google sends the suggested wait as e.g. {"retryDelay": "17s"} inside error.details. */
function retryDelayMs(err: any): number | undefined {
  const d = (err?.details ?? []).find((x: any) => typeof x?.retryDelay === 'string')?.retryDelay;
  const secs = d ? parseFloat(d) : NaN;
  return Number.isFinite(secs) ? secs * 1000 : undefined;
}

/**
 * Google Gemini via the plain REST API (free tier key from Google AI Studio).
 * Retries overloaded (503) and rate-limited (429) calls with backoff, then falls back to
 * lighter Flash models, since each model has its own free-tier capacity.
 */
export class GeminiProvider implements LLMProvider {
  readonly name = 'Gemini';
  /** The model that answered the last successful call (shown in Settings tests). */
  lastModel?: string;
  private models: string[];

  constructor(
    private apiKey: string,
    model: string,
    private sleep: Sleep = realSleep,
  ) {
    this.models = Array.from(new Set([model, ...GEMINI_FALLBACKS].filter(Boolean)));
  }

  async complete(req: LLMRequest): Promise<string> {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: req.maxTokens ?? 4096,
        ...(req.json ? { responseMimeType: 'application/json' } : {}),
      },
    });

    const now = Date.now();
    const ready = this.models.filter((m) => (cooldownUntil[m] ?? 0) <= now);
    const order = ready.length ? ready : this.models;
    let lastError: LLMError | undefined;

    for (const model of order) {
      for (let attempt = 0; attempt < ATTEMPTS_PER_MODEL; attempt++) {
        let res: Response;
        let data: any;
        try {
          ({ res, body: data } = await request(
            `${BASE}/${encodeURIComponent(model)}:generateContent`,
            { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey }, body },
            { timeoutMs: LLM_TIMEOUT_MS },
          ));
        } catch (e) {
          // A timeout means the model is too slow right now: try the next one rather than waiting again.
          if (e instanceof NetworkError && e.timedOut) {
            lastError = new LLMError(`Gemini (${model}): ${e.message}`, undefined, true);
            break;
          }
          // No connection: other models won't do better, and retrying for a minute only delays the fallback.
          if (attempt === ATTEMPTS_PER_MODEL - 1 || !(e instanceof NetworkError)) throw new LLMError((e as Error).message, undefined, true);
          await this.sleep(backoff(attempt));
          continue;
        }

        if (res.ok) {
          const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
          const text = parts
            .filter((p) => !p.thought)
            .map((p) => p.text ?? '')
            .join('');
          if (!text) throw new LLMError(`Gemini returned no text (${data?.candidates?.[0]?.finishReason ?? 'unknown'})`);
          delete cooldownUntil[model];
          this.lastModel = model;
          return text;
        }

        const err = data?.error;
        lastError = new LLMError(`Gemini ${res.status} (${model}): ${err?.message ?? res.statusText}`, res.status, isRetryable(res.status));

        // Bad key or bad request: no other model will do better.
        if (res.status === 400 || res.status === 401 || res.status === 403) throw lastError;
        // Unknown model name: go straight to the next one.
        if (res.status === 404) break;

        const hinted = retryDelayMs(err);
        // A long suggested wait means this model's quota is used up for now; try the next model instead.
        if (hinted !== undefined && hinted > MAX_WAIT_MS) break;
        if (attempt < ATTEMPTS_PER_MODEL - 1) await this.sleep(Math.min(hinted ?? backoff(attempt), MAX_WAIT_MS));
      }
      cooldownUntil[model] = Date.now() + COOLDOWN_MS;
    }
    throw lastError ?? new LLMError('Gemini is unavailable right now');
  }
}

/** 1.5s, 4s, ... with a little jitter so retries don't line up. */
function backoff(attempt: number): number {
  return 1500 * 2.5 ** attempt + Math.random() * 500;
}

/** For tests. */
export function resetGeminiCooldowns() {
  for (const k of Object.keys(cooldownUntil)) delete cooldownUntil[k];
}
