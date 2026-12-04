import { Settings } from '../settings';
import { AnthropicProvider } from './anthropic';
import { GeminiProvider } from './gemini';
import { OpenAIProvider } from './openai';
import { LLMProvider } from './types';

export * from './types';
export { extractJson } from './json';

/** The single place that decides which LLM backs the agent. */
export function createProvider(s: Settings): LLMProvider | null {
  if (s.provider === 'openai') {
    return s.openaiKey ? new OpenAIProvider(s.openaiKey.trim(), s.openaiModel.trim() || 'gpt-5-mini') : null;
  }
  if (s.provider === 'anthropic') {
    return s.anthropicKey ? new AnthropicProvider(s.anthropicKey.trim(), s.anthropicModel.trim()) : null;
  }
  return s.geminiKey ? new GeminiProvider(s.geminiKey.trim(), s.geminiModel.trim()) : null;
}
