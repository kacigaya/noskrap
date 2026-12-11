import { BotStorageError, createChallengePassHeaders, validateConfig } from "../core/index.js";
import { CHALLENGE_PASS_WINDOW_SECONDS, DEFAULT_CHALLENGE_PASS_LIMITS, VISITOR_COOKIE } from "../core/config.js";
import { getDefaultStorage } from "../core/memory-storage.js";
import { storageOperation } from "../core/score.js";
import { verifyVisitorCookie } from "../core/tokens.js";
import { getCookie } from "../internal/cookies.js";
import { validateDeadline, withDeadline } from "../internal/deadline.js";
import type { NoSkrapChallengePassConfig } from "./types.js";

export function createNoSkrapChallengePassHandler(
  config: NoSkrapChallengePassConfig,
) {
  validateConfig(config);
  validateDeadline(config.verificationTimeoutMs, "verificationTimeoutMs");
  if (typeof config.verifyChallenge !== "function") {
    throw new TypeError("verifyChallenge must be a function");
  }
  const limits = {
    visitor: config.challengePassLimits?.visitor ?? DEFAULT_CHALLENGE_PASS_LIMITS.visitor,
    ip: config.challengePassLimits?.ip ?? DEFAULT_CHALLENGE_PASS_LIMITS.ip,
  };
  if (![limits.visitor, limits.ip].every(limit => Number.isSafeInteger(limit) && limit >= 1)) {
    throw new TypeError("challengePassLimits must contain positive safe integers");
  }

  return async function noSkrapChallengePass(
    request: Request,
  ): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405, headers: { allow: "POST" },
      });
    }
    let verified: boolean;
    try {
      verified = await withDeadline(signal => config.verifyChallenge(request, signal),
        config.verificationTimeoutMs ?? 5000, request.signal);
    } catch {
      return Response.json({ error: "verification unavailable" }, { status: 503 });
    }
    if (verified !== true) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const token = getCookie(request, VISITOR_COOKIE);
    const visitor = token ? await verifyVisitorCookie(token, config.secret) : null;
    if (!visitor) {
      return Response.json(
        { error: "visitor cookie required" },
        { status: 401 },
      );
    }

    const storage = config.storage ?? getDefaultStorage();
    const ip = config.getClientIp?.(request)?.trim();
    let passes: number[];
    try {
      passes = await storageOperation(signal => Promise.all([
        storage.incrementCounter(`pass:${visitor.id}`, CHALLENGE_PASS_WINDOW_SECONDS, signal),
        ip ? storage.incrementCounter(`pass-ip:${ip}`, CHALLENGE_PASS_WINDOW_SECONDS, signal) : Promise.resolve(0),
      ]), config, request.signal);
    } catch (error) {
      if (!(error instanceof BotStorageError)) throw error;
      return Response.json({ error: "pass limit unavailable" }, { status: 503 });
    }
    if (passes[0] > limits.visitor || passes[1] > limits.ip) {
      return Response.json({ error: "too many challenge passes" }, {
        status: 429, headers: { "retry-after": String(CHALLENGE_PASS_WINDOW_SECONDS) },
      });
    }

    const headers = await createChallengePassHeaders(request, config);
    return Response.json({ ok: true }, { headers: headers! });
  };
}
