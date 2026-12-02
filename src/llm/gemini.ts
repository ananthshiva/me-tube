import { LLMError, LLMProvider, LLMRequest } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Google Gemini via the plain REST API (free tier key from Google AI Studio). */
export class GeminiProvider implements LLMProvider {
  readonly name = 'Gemini';

  constructor(
    private apiKey: string,
    private model: string,
  ) {}

  async complete(req: LLMRequest): Promise<string> {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: req.maxTokens ?? 4096,
        ...(req.json ? { responseMimeType: 'application/json' } : {}),
      },
    };

    // One retry on rate limits: the free tier allows only a handful of requests per minute.
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${BASE}/${encodeURIComponent(this.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
        const text = parts
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join('');
        if (!text) throw new LLMError(`Gemini returned no text (${data?.candidates?.[0]?.finishReason ?? 'unknown'})`);
        return text;
      }
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt === 0) {
        await new Promise((r) => setTimeout(r, 8000));
        continue;
      }
      let detail = '';
      try {
        detail = (await res.json())?.error?.message ?? '';
      } catch {
        // ignore
      }
      throw new LLMError(`Gemini ${res.status}: ${detail || res.statusText}`, res.status, retryable);
    }
  }
}
