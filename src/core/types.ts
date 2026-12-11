export type BotDecision = "allow" | "observe" | "challenge" | "block";

export interface BotReason {
  ruleId: string;
  score: number;
}

export interface VisitorState {
  id: string;
  lastSeen: number;
  lastInteractionAt?: number;
}

export interface BotStorage {
  getVisitor(id: string, signal?: AbortSignal): Promise<VisitorState | null>;
  // Atomically preserve the newest lastSeen/lastInteractionAt timestamps.
  setVisitor(
    id: string,
    state: VisitorState,
    ttlSeconds: number,
    signal?: AbortSignal,
  ): Promise<void>;
  incrementCounter(key: string, windowSeconds: number, signal?: AbortSignal): Promise<number>;
}

export interface RuleConfig {
  id: string;
  enabled?: boolean;
  score?: number;
}

export interface NoSkrapConfig {
  secret: string | string[];
  mode?: "observe" | "enforce";
  protectedRoutes?: string[];
  browserRoutes?: string[];
  apiRoutes?: string[];
  challengePath?: string;
  challengeTtlSeconds?: number;
  storageTimeoutMs?: number;
  contextTtlMs?: number;
  storageFailureMode?: "open" | "closed";
  getClientIp?: (request: Request) => string | null | undefined;
  storage?: BotStorage;
  thresholds?: {
    observe: number;
    challenge: number;
    block: number;
  };
  rules?: RuleConfig[];
  maxPageViewsWithoutInteraction?: number;
  automationUserAgents?: RegExp[];
  signalsTimeoutMs?: number;
  signals?: (request: Request, signal: AbortSignal) => BotReason[] | Promise<BotReason[]>;
  crawlerTimeoutMs?: number;
  verifyCrawler?: (request: Request, signal: AbortSignal) => boolean | Promise<boolean>;
  now?: () => number;
}

export interface BotResult {
  decision: BotDecision;
  score: number;
  reasons: BotReason[];
  visitorId: string;
  challengePassed: boolean;
  scoringAvailable: boolean;
  headers: Headers;
}

export interface TelemetryResult {
  visitorId: string;
  headers: Headers;
}

export class BotStorageError extends Error {
  constructor(cause: unknown) {
    super("NoSkrap storage unavailable", { cause });
    this.name = "BotStorageError";
  }
}

export interface TelemetryPayload {
  interacted: boolean;
}

export interface TelemetryTokenOptions {
  // Reject tokens younger than this. Defaults to 0: real visitors can click
  // within a second, and a scraper can wait out any minimum.
  minAgeMs?: number;
  // Defaults to 24 hours.
  maxAgeMs?: number;
}
