import type { Provider } from "./types";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { IntellectProvider } from "./intellect";
import type { ProviderName } from "../config";

export function createProvider(name: ProviderName): Provider {
  switch (name) {
    case "gemini":
      return new GeminiProvider();

    case "anthropic": {
      const apiKey = process.env.ANTHROPIC_API_KEY;

      if (!apiKey) {
        throw new Error("Missing ANTHROPIC_API_KEY in .env file.");
      }

      return new AnthropicProvider({ apiKey });
    }

    case "intellect":
      return new IntellectProvider();

    default:
      throw new Error(`Unsupported provider: ${name}`);
  }
}
