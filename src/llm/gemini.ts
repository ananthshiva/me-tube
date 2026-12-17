import { NetworkError, request } from '../net';
import { LLMError, LLMProvider, LLMRequest } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Tried in order after the chosen model when it is overloaded, rate limited or unavailable. */
export const GEMINI_FALLBACKS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];

const ATTEMPTS_PER_MODEL = 3;
/**
 * How long one model gets to answer before the next one is tried, and how long a whole call may
 * take across all models. With one 60-second limit per model, a slow model made people wait a
 * minute (or two, if the fallback was slow too) and then see a misleading "check your internet".
 */
export const GEMINI_TIMEOUTS = { perModelMs: 40_000, totalMs: 75_000 };
/** Below this much time left, another model can't realistically answer: give up instead. */
const MIN_TRY_MS = 8_000;
const MAX_WAIT_MS = 20_000;
/** After a model gives up, skip it for this long so every call doesn't wait on it again. */
const COOLDOWN_MS = 5 * 60_000;
const cooldownUntil: Record<string, number> = {};

type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Status codes worth retrying: 429 rate limit, 500/503/504 overloaded or flaky. */
const isRetryable = (status: number) => status === 429 || status >= 500;

/**
 * Gemini 3 Flash thinks at "medium" by default, which made replies slow enough to time out.
 * Ranking and preference edits need little reasoning, so Flash models are asked to think less.
 * Flash-Lite already defaults to minimal and Pro has its own defaults, so they're left alone, as
 * are Gemini 2.x names, which don't take thinkingLevel.
 */
export function thinkingFor(model: string): { thinkingLevel: 'low' } | undefined {
  const m = model.toLowerCase();
  if (!/flash/.test(m) || /lite|image/.test(m) || /gemini-(1|2)\./.test(m)) return undefined;
  return { thinkingLevel: 'low' };
}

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
    private timeouts = GEMINI_TIMEOUTS,
  ) {
    this.models = Array.from(new Set([model, ...GEMINI_FALLBACKS].filter(Boolean)));
  }

  async complete(req: LLMRequest): Promise<string> {
    const bodyFor = (model: string, thinking: boolean) =>
      JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: req.maxTokens ?? 4096,
          ...(req.json ? { responseMimeType: 'application/json' } : {}),
          ...(thinking && thinkingFor(model) ? { thinkingConfig: thinkingFor(model) } : {}),
        },
      });

    const start = Date.now();
    const ready = this.models.filter((m) => (cooldownUntil[m] ?? 0) <= start);
    const order = ready.length ? ready : this.models;
    let lastError: LLMError | undefined;
    const slow: string[] = [];

    for (const model of order) {
      let thinking = true;
      let tried = false;
      for (let attempt = 0; attempt < ATTEMPTS_PER_MODEL; attempt++) {
        const left = this.timeouts.totalMs - (Date.now() - start);
        if (left < Math.min(MIN_TRY_MS, this.timeouts.perModelMs / 5)) break;
        tried = true;
        let res: Response;
        let data: any;
        try {
          ({ res, body: data } = await request(
            `${BASE}/${encodeURIComponent(model)}:generateContent`,
            { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey }, body: bodyFor(model, thinking) },
            { timeoutMs: Math.min(this.timeouts.perModelMs, left) },
          ));
        } catch (e) {
          // A timeout means the model is too slow right now: try the next one rather than waiting again.
          if (e instanceof NetworkError && e.timedOut) {
            slow.push(model);
            lastError = new LLMError(
              `Gemini is too slow right now (no answer from ${slow.join(' or ')}). Try again in a minute.`,
              undefined,
              true,
            );
            break;
          }
          // No connection: other models won't do better, and retrying for a minute only delays the fallback.
          if (attempt === ATTEMPTS_PER_MODEL - 1 || !(e instanceof NetworkError)) throw e;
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

        // A model that doesn't take the thinking setting: ask again without it.
        if (res.status === 400 && thinking && thinkingFor(model) && /thinking/i.test(err?.message ?? '')) {
          thinking = false;
          attempt--;
          continue;
        }
        // Bad key or bad request: no other model will do better.
        if (res.status === 400 || res.status === 401 || res.status === 403) throw lastError;
        // Unknown model name: go straight to the next one.
        if (res.status === 404) break;

        const hinted = retryDelayMs(err);
        // A long suggested wait means this model's quota is used up for now; try the next model instead.
        if (hinted !== undefined && hinted > MAX_WAIT_MS) break;
        if (attempt < ATTEMPTS_PER_MODEL - 1) await this.sleep(Math.min(hinted ?? backoff(attempt), MAX_WAIT_MS));
      }
      // Only a model that actually failed is skipped next time, not one the time ran out before.
      if (tried) cooldownUntil[model] = Date.now() + COOLDOWN_MS;
    }
    throw lastError ?? new LLMError('Gemini is too slow right now. Try again in a minute.', undefined, true);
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
