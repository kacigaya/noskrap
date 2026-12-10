import { type TelemetryResult, BotStorageError, recordTelemetry, validateConfig } from "../core/index.js";
import { readBodyWithLimit } from "../internal/request-body.js";
import { validateDeadline, withDeadline } from "../internal/deadline.js";
import type { NoSkrapTelemetryConfig } from "./types.js";

const MAX_TELEMETRY_BYTES = 1024;

function isTelemetryPayload(value: unknown): value is { interacted: boolean } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>).interacted === "boolean"
  );
}

export function createNoSkrapTelemetryHandler(config: NoSkrapTelemetryConfig) {
  validateConfig(config);
  validateDeadline(config.verificationTimeoutMs, "verificationTimeoutMs");
  if (typeof config.verifyTelemetry !== "function") {
    throw new TypeError("verifyTelemetry must be a function");
  }

  return async function noSkrapTelemetry(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405, headers: { allow: "POST" },
      });
    }

    // Fast path for clients that honestly declare an oversized body.
    const contentLength = Number(request.headers.get("content-length"));
    if (contentLength > MAX_TELEMETRY_BYTES) {
      return new Response("Payload Too Large", { status: 413 });
    }

    let raw: Uint8Array | null;
    try {
      raw = await withDeadline(signal => readBodyWithLimit(request, MAX_TELEMETRY_BYTES, signal),
        config.verificationTimeoutMs ?? 5000, request.signal);
    } catch {
      return Response.json({ error: "body unavailable" }, { status: 408 });
    }
    if (raw === null) {
      return new Response("Payload Too Large", { status: 413 });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return Response.json({ error: "invalid payload" }, { status: 400 });
    }
    if (!isTelemetryPayload(parsed)) {
      return Response.json({ error: "invalid payload" }, { status: 400 });
    }

    const payload = { interacted: parsed.interacted };
    let verified: boolean;
    try {
      verified = await withDeadline(signal => config.verifyTelemetry(request, payload, raw, signal),
        config.verificationTimeoutMs ?? 5000, request.signal);
    } catch {
      return Response.json({ error: "verification unavailable" }, { status: 503 });
    }
    if (verified !== true) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    let result: TelemetryResult;
    try {
      result = await recordTelemetry(request, config, payload);
    } catch (error) {
      if (!(error instanceof BotStorageError)) throw error;
      return Response.json({ error: "telemetry unavailable" }, { status: 503 });
    }

    return Response.json(
      { ok: true },
      {
        headers: result.headers,
      },
    );
  };
}
