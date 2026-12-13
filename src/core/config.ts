import type { BotReason, NoSkrapConfig, VisitorState } from "./types.js";
import { validateDeadline } from "../internal/deadline.js";

export const DEFAULT_THRESHOLDS = { observe: 30, challenge: 60, block: 85 };
export const VISITOR_COOKIE = "noskrap_visitor";
export const CHALLENGE_COOKIE = "noskrap_challenge";
export const VISITOR_TTL_SECONDS = 60 * 60 * 24 * 30;
export const CHALLENGE_TTL_SECONDS = 10 * 60;
export const RATE_WINDOW_SECONDS = 60;
export const IP_BURST_LIMIT = 60;
export const VISITOR_BURST_LIMIT = 30;
// A heavy burst alone must reach the default challenge band (35 + 30 = 65).
export const HEAVY_BURST_FACTOR = 3;
// New visitors per trusted IP per window. Shared NATs see many first visits,
// so the limit stays well above what one household or office produces.
export const NEW_VISITOR_LIMIT = 20;
export const PREFETCH_BURST_FACTOR = 4;
export const REPEATED_OBSERVE_WINDOW_SECONDS = 10 * 60;
export const REPEATED_OBSERVE_LIMIT = 5;
export const REPEATED_OBSERVE_IP_LIMIT = 20;
export const CHALLENGE_PASS_WINDOW_SECONDS = 60 * 60;
export const DEFAULT_CHALLENGE_PASS_LIMITS = { visitor: 10, ip: 60 };

export const INTERACTION_TTL_MS = 10 * 60 * 1000;
export const INTERACTION_MEMORY_SECONDS = 24 * 60 * 60;
const MIN_SECRET_LENGTH = 32;
// Layouts stay mounted across client navigation, so a beacon can hold its
// token for hours. The token is visitor-bound and a scraper can fetch a fresh
// one from any page, so a short lifetime would only break long sessions.
export const TELEMETRY_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function firstSecret(secret: string | string[]): string {
  return Array.isArray(secret) ? secret[0] : secret;
}

const routeLists = ["protectedRoutes", "browserRoutes", "apiRoutes"] as const;
type RouteList = typeof routeLists[number];

function normalizeRoute(path: string): string {
  return path.replace(/\/+$/, "") || "/";
}

export function matchRoute(pathname: string, config: NoSkrapConfig) {
  const path = normalizeRoute(pathname);
  let match: { prefix: string; policy: RouteList } | undefined;
  for (const policy of routeLists) {
    for (const route of config[policy] ?? []) {
      const prefix = normalizeRoute(route);
      if (match && prefix.length <= match.prefix.length) continue;
      if (prefix === "/" || path === prefix || path.startsWith(`${prefix}/`)) {
        match = { prefix, policy };
      }
    }
  }
  return match;
}

export function validateConfig(config: NoSkrapConfig): void {
  validateSecrets(config.secret);
  const routes = new Map<string, RouteList>();
  for (const policy of routeLists) {
    const paths = config[policy];
    if (paths === undefined) continue;
    if (!Array.isArray(paths)) throw new TypeError(`${policy} must be an array`);
    for (const path of paths) {
      if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || /[?#\\]/.test(path)) {
        throw new TypeError(`${policy} must contain absolute URL paths`);
      }
      const prefix = normalizeRoute(path);
      const previous = routes.get(prefix);
      if (previous && previous !== policy) throw new TypeError(`${prefix} appears in both ${previous} and ${policy}`);
      routes.set(prefix, policy);
    }
  }
  validateDeadline(config.storageTimeoutMs, "storageTimeoutMs");
  validateDeadline(config.contextTtlMs, "contextTtlMs");
  validateDeadline(config.signalsTimeoutMs, "signalsTimeoutMs");
  validateDeadline(config.crawlerTimeoutMs, "crawlerTimeoutMs");
  for (const name of ["signals", "verifyCrawler"] as const) {
    if (config[name] !== undefined && typeof config[name] !== "function") throw new TypeError(`${name} must be a function`);
  }
  if (config.maxPageViewsWithoutInteraction !== undefined &&
    (!Number.isSafeInteger(config.maxPageViewsWithoutInteraction) || config.maxPageViewsWithoutInteraction < 1)) {
    throw new TypeError("maxPageViewsWithoutInteraction must be a positive safe integer");
  }
  if (config.automationUserAgents !== undefined && (!Array.isArray(config.automationUserAgents) ||
    config.automationUserAgents.some(pattern => !(pattern instanceof RegExp)))) {
    throw new TypeError("automationUserAgents must contain regular expressions");
  }
  if ((config.contextTtlMs ?? 0) > 300_000) throw new TypeError("contextTtlMs must not exceed 300000");
  if (config.storageFailureMode !== undefined && !["open", "closed"].includes(config.storageFailureMode)) {
    throw new TypeError('storageFailureMode must be "open" or "closed"');
  }
  if (
    config.mode !== undefined &&
    !["observe", "enforce"].includes(config.mode)
  ) {
    throw new TypeError('mode must be "observe" or "enforce"');
  }

  if (
    config.getClientIp !== undefined &&
    typeof config.getClientIp !== "function"
  ) {
    throw new TypeError("getClientIp must be a function");
  }

  const thresholds = config.thresholds ?? DEFAULT_THRESHOLDS;
  if (
    ![thresholds.observe, thresholds.challenge, thresholds.block].every(
      (value) => Number.isFinite(value) && value >= 0 && value <= 100,
    ) ||
    thresholds.observe > thresholds.challenge ||
    thresholds.challenge > thresholds.block
  ) {
    throw new TypeError(
      "thresholds must be ordered numbers between 0 and 100",
    );
  }

  if (
    config.challengeTtlSeconds !== undefined &&
    (!Number.isInteger(config.challengeTtlSeconds) ||
      config.challengeTtlSeconds < 1)
  ) {
    throw new TypeError("challengeTtlSeconds must be a positive integer");
  }

  for (const rule of config.rules ?? []) {
    if (
      typeof rule.id !== "string" ||
      rule.id.length === 0 ||
      (rule.score !== undefined &&
        (!Number.isFinite(rule.score) || rule.score < 0))
    ) {
      throw new TypeError("rules require an id and a non-negative score");
    }
  }
}

export function isCustomReason(value: unknown): value is BotReason {
  if (typeof value !== "object" || value === null) return false;
  return "ruleId" in value && typeof value.ruleId === "string" && /^custom\.[a-zA-Z0-9_.-]{1,120}$/.test(value.ruleId) &&
    "score" in value && typeof value.score === "number" && Number.isFinite(value.score) && value.score >= 0 && value.score <= 100;
}

export function validateWindow(seconds: number): void {
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new TypeError("window/ttl must be a positive safe integer");
}

export function validateVisitorState(id: string, state: VisitorState, ttlSeconds: number): void {
  validateWindow(ttlSeconds);
  if (!id || state.id !== id || !Number.isFinite(state.lastSeen) ||
    (state.lastInteractionAt !== undefined && !Number.isFinite(state.lastInteractionAt))) {
    throw new TypeError("visitor state must have a matching id and finite timestamps");
  }
}

export function validateSecrets(secret: string | string[]): void {
  const secrets = Array.isArray(secret) ? secret : [secret];
  if (
    secrets.length === 0 ||
    secrets.some(
      (secret) =>
        typeof secret !== "string" || secret.length < MIN_SECRET_LENGTH,
    )
  ) {
    throw new TypeError(
      `secret must contain at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
}
