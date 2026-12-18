import { createHash } from "node:crypto";

/** Response and judge-verdict cache. Keys are hashes of the full request, so any prompt edit misses. */
export interface Cache {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown): Promise<void>;
}

export function cacheKey(parts: Record<string, unknown>): string {
  // Sorted [key, value] pairs give a stable serialisation regardless of insertion order.
  const pairs = Object.keys(parts).sort().map((k) => [k, parts[k]]);
  return createHash("sha256").update(JSON.stringify(pairs)).digest("hex");
}

export class MemoryCache implements Cache {
  private store = new Map<string, unknown>();

  async get(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  async set(key: string, value: unknown) {
    this.store.set(key, value);
  }
}
