import type { BotResult, NoSkrapConfig } from "../core/index.js";

export type NoSkrapObservation = Pick<
  BotResult,
  "decision" | "score" | "reasons" | "challengePassed" | "scoringAvailable"
>;

export interface NoSkrapProxyConfig extends NoSkrapConfig {
  // Exact paths only. Keep verification and abuse limits in these handlers.
  recoveryRoutes?: string[];
  // Resolve routing before scoring so context is bound to the destination.
  rewrite?: (request: Request) => URL | null;
  onDecisionTimeoutMs?: number;
  onDecision?: (
    result: NoSkrapObservation,
    request: Request,
    signal: AbortSignal,
  ) => void | Promise<void>;
}

export interface NoSkrapTelemetryConfig extends NoSkrapConfig {
  verificationTimeoutMs?: number;
  verifyTelemetry: (
    request: Request,
    payload: { interacted: boolean },
    rawBody: Uint8Array,
    signal: AbortSignal,
  ) => boolean | Promise<boolean>;
}

export interface NoSkrapChallengePassConfig extends NoSkrapConfig {
  verificationTimeoutMs?: number;
  challengePassLimits?: { visitor?: number; ip?: number };
  verifyChallenge: (request: Request, signal: AbortSignal) => boolean | Promise<boolean>;
}
