
import { sleep } from "../concurrency";
import type { Completion, CompletionOptions, Provider } from "./types";

export interface GeminiOptions {
  apiKey?: string;
  maxRetries?: number;
  maxBackoffMs?: number;
}

export class GeminiProvider implements Provider {
  private apiKey: string;

  constructor(private opts: GeminiOptions = {}) {
    this.apiKey =
      opts.apiKey ??
      process.env.GEMINI_API_KEY ??
      process.env.GOOGLE_API_KEY ??
      "";

    if (!this.apiKey) {
      throw new Error(
        "Missing Gemini API key. Set GEMINI_API_KEY in your .env file."
      );
    }
  }

  async complete(
    prompt: string,
    {
      model,
      temperature = 0,
      maxTokens = 1024,
    }: CompletionOptions
  ): Promise<Completion> {
    const maxRetries = this.opts.maxRetries ?? 6;
    const maxBackoff = this.opts.maxBackoffMs ?? 60_000;

    let delay = 1_000;

    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/` +
      `${encodeURIComponent(model)}:generateContent`;

    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature,
              maxOutputTokens: maxTokens,
            },
          }),
        });

        if (!response.ok) {
          const error = await response.text();

          if (
            [429, 500, 502, 503, 504].includes(response.status) &&
            attempt < maxRetries
          ) {
            await sleep(delay + Math.random() * delay);
            delay = Math.min(delay * 2, maxBackoff);
            continue;
          }

          throw new Error(
            `Gemini API error ${response.status}: ${error}`
          );
        }

        const data = await response.json();

        const text = (data.candidates?.[0]?.content?.parts ?? [])
          .map((part: { text?: string }) => part.text ?? "")
          .join("");

        if (!text) {
          throw new Error(
            `Gemini returned no text. Response: ${JSON.stringify(data)}`
          );
        }

        return {
          text,
          model,
          inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
          outputTokens:
            data.usageMetadata?.candidatesTokenCount ?? 0,
        };
      } catch (err) {
        if (
          err instanceof Error &&
          err.message.startsWith("Gemini API error")
        ) {
          throw err;
        }

        if (attempt >= maxRetries) {
          throw err;
        }

        await sleep(delay + Math.random() * delay);
        delay = Math.min(delay * 2, maxBackoff);
      }
    }
  }
}
