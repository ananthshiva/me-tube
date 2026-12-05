import { LLM_TIMEOUT_MS, request } from '../net';
import { LLMError, LLMProvider, LLMRequest } from './types';

const URL = 'https://api.anthropic.com/v1/messages';

/**
 * Claude via the Messages API over plain fetch. The official SDK is not used here because
 * Metro's dev-mode module loader trips over its circular re-exports and crashes the app at
 * startup ("Cannot read property 'BetaToolRunner' of undefined").
 * The key lives on the phone (personal use), which is what the direct-browser-access header allows.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = 'Claude';

  constructor(
    private apiKey: string,
    private model: string,
  ) {}

  async complete(req: LLMRequest): Promise<string> {
    const body = {
      model: this.model,
      max_tokens: req.maxTokens ?? 4096,
      system: req.json ? `${req.system}\n\nRespond with a single JSON value and nothing else.` : req.system,
      messages: [{ role: 'user', content: req.prompt }],
      // Ranking and preference edits are simple tasks; low effort keeps them fast and cheap.
      output_config: { effort: 'low' },
    };

    for (let attempt = 0; ; attempt++) {
      const { res, body: data } = await request(
        URL,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify(body),
        },
        { timeoutMs: LLM_TIMEOUT_MS },
      );
      if (res.ok) {
        if (data?.stop_reason === 'refusal') throw new LLMError('Claude declined this request');
        return (data?.content ?? [])
          .filter((b: { type: string }) => b.type === 'text')
          .map((b: { text: string }) => b.text)
          .join('');
      }
      const retryable = res.status === 429 || res.status === 529 || res.status >= 500;
      if (retryable && attempt < 2) {
        const wait = Number(res.headers.get('retry-after')) || 2 ** attempt * 3;
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      if (res.status === 401) throw new LLMError('Anthropic API key was rejected', 401);
      throw new LLMError(`Claude ${res.status}: ${data?.error?.message ?? res.statusText}`, res.status, retryable);
    }
  }
}
