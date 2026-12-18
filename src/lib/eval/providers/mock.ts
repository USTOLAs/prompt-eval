import type { Completion, CompletionOptions, Provider } from "./types";

/** Deterministic provider for tests and dry runs. The responder maps a prompt to output text. */
export class MockProvider implements Provider {
  calls = 0;

  constructor(private responder: (prompt: string) => string = () => "") {}

  async complete(prompt: string, { model }: CompletionOptions): Promise<Completion> {
    this.calls++;
    return { text: this.responder(prompt), model, inputTokens: 0, outputTokens: 0 };
  }
}
