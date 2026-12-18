import Anthropic from "@anthropic-ai/sdk";
import { sleep } from "../concurrency";
import type { Completion, CompletionOptions, Provider } from "./types";

const isRetryable = (e: unknown) =>
  e instanceof Anthropic.RateLimitError ||
  e instanceof Anthropic.InternalServerError ||
  e instanceof Anthropic.APIConnectionError;

export interface AnthropicOptions {
  apiKey?: string;
  maxRetries?: number;
  maxBackoffMs?: number;
}

/**
 * Messages API client with exponential backoff and jitter on 429, 5xx and network errors.
 * Reads ANTHROPIC_API_KEY from the environment unless apiKey is passed.
 * The SDK's built-in retries are disabled so backoff lives in one place.
 */
export class AnthropicProvider implements Provider {
  private client: Anthropic;

  constructor(private opts: AnthropicOptions = {}) {
    this.client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 0 });
  }

  async complete(prompt: string, { model, temperature = 0, maxTokens = 1024 }: CompletionOptions): Promise<Completion> {
    const maxRetries = this.opts.maxRetries ?? 6;
    const maxBackoff = this.opts.maxBackoffMs ?? 60_000;
    let delay = 1_000;

    for (let attempt = 0; ; attempt++) {
      try {
        const msg = await this.client.messages.create({
          model,
          max_tokens: maxTokens,
          temperature,
          messages: [{ role: "user", content: prompt }],
        });
        const text = msg.content.map((block) => (block.type === "text" ? block.text : "")).join("");
        return {
          text,
          model,
          inputTokens: msg.usage.input_tokens,
          outputTokens: msg.usage.output_tokens,
        };
      } catch (err) {
        if (!isRetryable(err) || attempt >= maxRetries) throw err;
      }
      await sleep(delay + Math.random() * delay);
      delay = Math.min(delay * 2, maxBackoff);
    }
  }
}
