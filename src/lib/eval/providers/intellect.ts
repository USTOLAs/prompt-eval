import type { Completion, CompletionOptions, Provider } from "./types";

export class IntellectProvider implements Provider {
  private apiKey: string;

  constructor() {
    this.apiKey = process.env.OPENROUTER_API_KEY ?? "";

    if (!this.apiKey) {
      throw new Error("Missing OPENROUTER_API_KEY in .env file.");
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
    let delay = 1000;

    for (let attempt = 0; attempt <= 3; attempt++) {
      try {
        const response = await fetch(
          "https://openrouter.ai/api/v1/chat/completions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: prompt }],
              temperature,
              max_tokens: maxTokens,
            }),
          }
        );

        if (!response.ok) {
          const error = await response.text();

          if (
            [429, 500, 502, 503, 504].includes(response.status) &&
            attempt < 3
          ) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            delay *= 2;
            continue;
          }

          throw new Error(`OpenRouter API error ${response.status}: ${error}`);
        }

        const data = await response.json();
        const text = data.choices?.[0]?.message?.content;

        if (typeof text !== "string" || !text.trim()) {
          throw new Error("OpenRouter returned an empty response.");
        }

        return {
          text,
          model,
          inputTokens: data.usage?.prompt_tokens ?? 0,
          outputTokens: data.usage?.completion_tokens ?? 0,
        };
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.startsWith("OpenRouter API error")
        ) {
          throw error;
        }

        if (attempt >= 3) {
          throw error;
        }

        await new Promise((resolve) => setTimeout(resolve, delay));
        delay *= 2;
      }
    }

    throw new Error("OpenRouter request failed after retries.");
  }
}
