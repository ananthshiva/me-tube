// Pure helpers that strip API keys and personal data from crash reports before they leave the phone.
// Kept free of React Native imports so the node test runner can exercise them.

// Shapes of the keys this app handles. Matched anywhere in a string.
const KEY_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g, // Google (Gemini, YouTube Data API)
  /sk-ant-[0-9A-Za-z_-]{10,}/g, // Anthropic
  /sk-(?:proj-)?[0-9A-Za-z_-]{20,}/g, // OpenAI
  /(Bearer\s+)[^\s"']+/gi,
  /([?&](?:key|api_key|apikey|access_token|token)=)[^&#\s"']+/gi,
];

export const REDACTED = '[redacted]';

/** Exact values to remove wherever they appear, such as the keys saved in Settings. */
let knownSecrets: string[] = [];

export function setKnownSecrets(values: Array<string | undefined | null>) {
  // Very short values would redact ordinary words, so only keep real-looking secrets.
  knownSecrets = values.filter((v): v is string => typeof v === 'string' && v.trim().length >= 8).map((v) => v.trim());
}

export function redact(text: string): string {
  let out = text;
  for (const secret of knownSecrets) out = out.split(secret).join(REDACTED);
  for (const re of KEY_PATTERNS) {
    out = out.replace(re, (match, prefix) => (typeof prefix === 'string' && match.startsWith(prefix) ? prefix + REDACTED : REDACTED));
  }
  return out;
}

/** Drops the query string and fragment, which is where the YouTube key travels. */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** Returns a copy of any JSON-like value with every string run through `redact`. */
export function scrubDeep<T>(value: T, depth = 0): T {
  if (depth > 12) return value;
  if (typeof value === 'string') return redact(value) as T;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = scrubDeep(v, depth + 1);
    return out as T;
  }
  return value;
}

// Minimal shapes of the Sentry objects we touch, so this file needs no Sentry import.
interface EventLike {
  user?: unknown;
  request?: { url?: string; query_string?: unknown; headers?: unknown; cookies?: unknown; data?: unknown };
}
interface BreadcrumbLike {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

export function scrubEvent<E extends EventLike>(event: E): E {
  const e = scrubDeep(event);
  delete e.user;
  if (e.request) {
    if (e.request.url) e.request.url = stripQuery(e.request.url);
    delete e.request.query_string;
    delete e.request.headers;
    delete e.request.cookies;
    delete e.request.data;
  }
  return e;
}

export function scrubBreadcrumb<B extends BreadcrumbLike>(crumb: B): B | null {
  const b = scrubDeep(crumb);
  if (b.category === 'xhr' || b.category === 'fetch') {
    // Keep method, host/path and status; drop the query string and any bodies.
    const { url, method, status_code } = (b.data ?? {}) as { url?: unknown; method?: unknown; status_code?: unknown };
    b.data = { url: typeof url === 'string' ? stripQuery(url) : undefined, method, status_code };
  }
  // Console output can echo LLM prompts and replies (the user's tastes), so leave it out.
  if (b.category === 'console') return null;
  return b;
}
