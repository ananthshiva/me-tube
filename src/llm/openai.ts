import { LLM_TIMEOUT_MS, request } from '../net';
import { LLMError, LLMProvider, LLMRequest } from './types';

const URL = 'https://api.openai.com/v1/chat/completions';

/** Reasoning models (gpt-5 family, o-series) take a reasoning effort and no temperature. */
const isReasoningModel = (m: string) => /^(gpt-5|o\d)/i.test(m);

/**
 * OpenAI via the Chat Completions API over plain fetch (no SDK, same as the Claude provider).
 * JSON mode is used when the app needs a JSON reply; every such prompt mentions JSON, as OpenAI requires.
 */
export class OpenAIProvider implements LLMProvider {
  readonly name = 'OpenAI';

  constructor(
    private apiKey: string,
    private model: string,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async complete(req: LLMRequest): Promise<string> {
    const reasoning = isReasoningModel(this.model);
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: req.json ? `${req.system}\n\nRespond with a single JSON object.` : req.system },
        { role: 'user', content: req.prompt },
      ],
      // Reasoning tokens count toward this limit, so leave headroom above the answer itself.
      max_completion_tokens: (req.maxTokens ?? 4096) + (reasoning ? 4096 : 0),
      ...(reasoning ? { reasoning_effort: 'low' } : { temperature: 0.4 }),
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
    };

    for (let attempt = 0; ; attempt++) {
      const { res, body: data } = await request(
        URL,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
        },
        { timeoutMs: LLM_TIMEOUT_MS },
      );
      if (res.ok) {
        const choice = data?.choices?.[0];
        const text: string = choice?.message?.content ?? '';
        if (choice?.message?.refusal) throw new LLMError('OpenAI declined this request');
        if (!text) throw new LLMError(`OpenAI returned no text (${choice?.finish_reason ?? 'unknown'})`);
        return text;
      }
      const message: string = data?.error?.message ?? res.statusText;
      // 429 with "insufficient_quota" means the account has no credit: retrying won't help.
      const noCredit = data?.error?.code === 'insufficient_quota';
      const retryable = !noCredit && (res.status === 429 || res.status >= 500);
      if (retryable && attempt < 2) {
        const wait = Number(res.headers.get('retry-after')) || 2 ** attempt * 3;
        await this.sleep(Math.min(wait, 20) * 1000);
        continue;
      }
      if (res.status === 401) throw new LLMError('OpenAI API key was rejected', 401);
      if (noCredit) throw new LLMError('Your OpenAI account has no API credit left (platform.openai.com → Billing)', 429);
      throw new LLMError(`OpenAI ${res.status}: ${message}`, res.status, retryable);
    }
  }
}
