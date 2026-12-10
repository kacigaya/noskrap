import { createChallengePassHeaders, validateConfig } from "../core/index.js";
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

    const headers = await createChallengePassHeaders(request, config);
    if (!headers) {
      return Response.json(
        { error: "visitor cookie required" },
        { status: 401 },
      );
    }

    return Response.json(
      { ok: true },
      {
        headers,
      },
    );
  };
}
