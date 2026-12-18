export interface CompletionOptions {
  model: string;
  temperature?: number;
  maxTokens?: number;
}

export interface Completion {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** Every model backend implements this. Add OpenAI, Bedrock, etc. alongside Anthropic. */
export interface Provider {
  complete(prompt: string, options: CompletionOptions): Promise<Completion>;
}
