import type { BotStorage, VisitorState } from "./types.js";
import { validateVisitorState, validateWindow } from "./config.js";

let defaultMemoryStorage: MemoryBotStorage | undefined;
let warnedAboutDefaultStorage = false;

export class MemoryBotStorage implements BotStorage {
  private sweepTimes = new WeakMap<object, number>();
  private visitors = new Map<
    string,
    { value: VisitorState; expiresAt: number }
  >();
  private counters = new Map<string, { value: number; previous: number; bucket: number; expiresAt: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxEntries = 10_000,
  ) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new TypeError("maxEntries must be a positive integer");
    }
  }

  async getVisitor(id: string): Promise<VisitorState | null> {
    const entry = this.visitors.get(id);
    if (!entry || entry.expiresAt <= this.now()) {
      this.visitors.delete(id);
      return null;
    }
    return { ...entry.value };
  }

  async setVisitor(
    id: string,
    state: VisitorState,
    ttlSeconds: number,
  ): Promise<void> {
    validateVisitorState(id, state, ttlSeconds);
    const previous = this.visitors.get(id);
    const existing = previous && previous.expiresAt > this.now() ? previous.value : undefined;
    const lastInteractionAt = Math.max(existing?.lastInteractionAt ?? -Infinity, state.lastInteractionAt ?? -Infinity);
    this.makeRoom(this.visitors, id);
    this.visitors.set(id, {
      value: {
        id,
        lastSeen: Math.max(existing?.lastSeen ?? -Infinity, state.lastSeen),
        ...(lastInteractionAt === -Infinity ? {} : { lastInteractionAt }),
      },
      expiresAt: this.now() + ttlSeconds * 1000,
    });
  }

  async incrementCounter(key: string, windowSeconds: number): Promise<number> {
    validateWindow(windowSeconds);
    key = `${windowSeconds}:${key}`;
    const now = this.now();
    const duration = windowSeconds * 1000;
    const existing = this.counters.get(key);
    const bucket = Math.max(Math.floor(now / duration), existing?.bucket ?? -Infinity);
    const previous = existing && existing.expiresAt > now
      ? bucket === existing.bucket ? existing.previous : bucket === existing.bucket + 1 ? existing.value : 0
      : 0;
    const value = existing && bucket === existing.bucket && existing.expiresAt > now ? existing.value + 1 : 1;
    this.makeRoom(this.counters, key);
    this.counters.set(key, { value, previous, bucket, expiresAt: Math.max(existing?.expiresAt ?? 0, now + duration * 2) });
    return value + previous * Math.min(1, 1 - (now - bucket * duration) / duration);
  }

  private makeRoom<T extends { expiresAt: number }>(
    map: Map<string, T>,
    nextKey: string,
  ): void {
    if (map.has(nextKey) || map.size < this.maxEntries) return;

    const now = this.now();
    // Sweep at most once per second, not once per insertion under a flood.
    if (now - (this.sweepTimes.get(map) ?? -Infinity) >= 1000) {
      this.sweepTimes.set(map, now);
      for (const [key, entry] of map) {
        if (entry.expiresAt <= now) map.delete(key);
      }
    }

    if (map.size >= this.maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
  }
}

// The fallback keeps state in this process only, so a deployment that runs more
// than one instance silently loses rate limiting and interaction continuity.
// Warn once per runtime rather than per request.
export function getDefaultStorage(): MemoryBotStorage {
  if (!warnedAboutDefaultStorage) {
    warnedAboutDefaultStorage = true;
    console.warn(
      "NoSkrap: no `storage` configured, falling back to in-memory storage. " +
        "State is process-local, so rate limiting and interaction continuity " +
        "degrade across Next.js proxy/route bundles and serverless, edge, or multi-instance deployments. " +
        "Pass a shared `storage` implementation in production.",
    );
  }
  defaultMemoryStorage ??= new MemoryBotStorage();
  return defaultMemoryStorage;
}
