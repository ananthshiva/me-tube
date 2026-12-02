/**
 * Every LLM the app can use implements this one method. The agent code only talks to
 * this interface, so switching Gemini -> Claude is a settings change, not a code change.
 */
export interface LLMProvider {
  readonly name: string;
  /** Model that answered the last call, if the provider can fall back between models. */
  lastModel?: string;
  /** Returns the model's raw text. Callers ask for JSON in the prompt and parse it with extractJson. */
  complete(req: LLMRequest): Promise<string>;
}

export interface LLMRequest {
  system: string;
  prompt: string;
  /** Hint that the reply must be a single JSON value. */
  json?: boolean;
  maxTokens?: number;
}

export class LLMError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryable = false,
  ) {
    super(message);
  }
}
