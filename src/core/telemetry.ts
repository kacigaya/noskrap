import type { NoSkrapConfig, TelemetryPayload, TelemetryResult } from "./types.js";
import { INTERACTION_TTL_MS, VISITOR_COOKIE, validateConfig } from "./config.js";
import { verifyVisitorCookie, visitorHeaders } from "./tokens.js";
import { getDefaultStorage } from "./memory-storage.js";
import { storageOperation } from "./score.js";
import { createId } from "../internal/crypto.js";
import { getCookie } from "../internal/cookies.js";

export async function recordTelemetry(
  request: Request,
  config: NoSkrapConfig,
  payload: TelemetryPayload,
): Promise<TelemetryResult> {
  validateConfig(config);
  if (typeof payload.interacted !== "boolean") throw new TypeError("interacted must be a boolean");
  const token = getCookie(request, VISITOR_COOKIE);
  const visitor = token ? await verifyVisitorCookie(token, config.secret) : null;
  const visitorId = visitor?.id ?? createId();
  const now = config.now?.() ?? Date.now();
  const storage = config.storage ?? getDefaultStorage();
  if (payload.interacted) {
    await storageOperation(signal => storage.setVisitor(
      visitorId,
      { id: visitorId, lastSeen: now, lastInteractionAt: now },
      // Keep the page-counter generation until both sliding buckets have expired.
      INTERACTION_TTL_MS / 1000 * (config.maxPageViewsWithoutInteraction === undefined ? 1 : 2), signal,
    ), config, request.signal);
  }
  return { visitorId, headers: await visitorHeaders(visitorId, config.secret) };
}
