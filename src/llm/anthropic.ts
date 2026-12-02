import Anthropic from '@anthropic-ai/sdk';
import { LLMError, LLMProvider, LLMRequest } from './types';

/**
 * Claude via the official SDK. Ready for when you swap the Gemini key for an Anthropic key.
 * dangerouslyAllowBrowser is needed because the key lives on the phone (personal use only).
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = 'Claude';
  private client: Anthropic;

  constructor(
    apiKey: string,
    private model: string,
  ) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  }

  async complete(req: LLMRequest): Promise<string> {
    try {
      const msg = await this.client.messages.create({
        model: this.model,
        max_tokens: req.maxTokens ?? 4096,
        system: req.json ? `${req.system}\n\nRespond with a single JSON value and nothing else.` : req.system,
        messages: [{ role: 'user', content: req.prompt }],
        // Ranking and preference edits are simple tasks; low effort keeps them fast and cheap.
        output_config: { effort: 'low' },
      });
      if (msg.stop_reason === 'refusal') throw new LLMError('Claude declined this request');
      return msg.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('');
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new LLMError('Claude rate limit hit', 429, true);
      if (e instanceof Anthropic.AuthenticationError) throw new LLMError('Anthropic API key was rejected', 401);
      if (e instanceof Anthropic.APIError) throw new LLMError(`Claude error: ${e.message}`, e.status ?? undefined);
      throw e;
    }
  }
}
