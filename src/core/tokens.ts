import type { NoSkrapConfig, TelemetryTokenOptions } from "./types.js";
import { CHALLENGE_COOKIE, CHALLENGE_TTL_SECONDS, TELEMETRY_TOKEN_MAX_AGE_MS, VISITOR_COOKIE, VISITOR_TTL_SECONDS, firstSecret, validateConfig, validateSecrets } from "./config.js";
import { base64UrlDecode, encodeJson, hmac, verifyHmac } from "../internal/crypto.js";
import { getCookie } from "../internal/cookies.js";

export const TELEMETRY_TOKEN_HEADER = "x-noskrap-telemetry";

export async function visitorHeaders(visitorId: string, secret: string | string[]): Promise<Headers> {
  const token = await signVisitorToken({ id: visitorId }, firstSecret(secret));
  return new Headers({ "set-cookie": `${VISITOR_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${VISITOR_TTL_SECONDS}` });
}

export async function createChallengePassHeaders(
  request: Request,
  config: NoSkrapConfig,
): Promise<Headers | null> {
  validateConfig(config);
  const visitorToken = getCookie(request, VISITOR_COOKIE);
  const visitor = visitorToken
    ? await verifyVisitorCookie(visitorToken, config.secret)
    : null;
  if (!visitor) return null;

  const now = config.now?.() ?? Date.now();
  const maxAge = config.challengeTtlSeconds ?? CHALLENGE_TTL_SECONDS;
  const token = await signChallengePassToken(
    {
      id: visitor.id,
      expiresAt: now + maxAge * 1000,
    },
    firstSecret(config.secret),
  );

  const headers = new Headers();
  headers.append(
    "set-cookie",
    `${CHALLENGE_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`,
  );
  return headers;
}

export async function verifyChallengePass(
  request: Request,
  config: NoSkrapConfig,
): Promise<boolean> {
  validateConfig(config);
  const visitorToken = getCookie(request, VISITOR_COOKIE);
  const challengeToken = getCookie(request, CHALLENGE_COOKIE);
  if (!visitorToken || !challengeToken) return false;

  const visitor = await verifyVisitorCookie(visitorToken, config.secret);
  const challenge = await verifyChallengePassToken(challengeToken, config.secret);
  const now = config.now?.() ?? Date.now();

  return Boolean(
    visitor &&
      challenge &&
      challenge.id === visitor.id &&
      challenge.expiresAt > now,
  );
}

interface TelemetryToken {
  id: string;
  kind: "noskrap-telemetry";
  issuedAt: number;
}

// Issue while rendering the page. Returns null without a valid visitor cookie;
// behind the NoSkrap proxy, first visits already carry the new cookie.
export async function createTelemetryToken(
  request: Request,
  config: NoSkrapConfig,
): Promise<string | null> {
  validateConfig(config);
  const visitorToken = getCookie(request, VISITOR_COOKIE);
  const visitor = visitorToken ? await verifyVisitorCookie(visitorToken, config.secret) : null;
  if (!visitor) return null;
  const token: TelemetryToken = {
    id: visitor.id,
    kind: "noskrap-telemetry",
    issuedAt: config.now?.() ?? Date.now(),
  };
  return signVisitorToken(token, firstSecret(config.secret));
}

// Checks the `x-noskrap-telemetry` header against the visitor cookie. This
// proves the visitor loaded a page you rendered, not that a human used it.
export async function verifyTelemetryToken(
  request: Request,
  config: NoSkrapConfig,
  options: TelemetryTokenOptions = {},
): Promise<boolean> {
  validateConfig(config);
  const minAgeMs = options.minAgeMs ?? 0;
  const maxAgeMs = options.maxAgeMs ?? TELEMETRY_TOKEN_MAX_AGE_MS;
  if (!(minAgeMs >= 0 && maxAgeMs > minAgeMs && Number.isFinite(maxAgeMs))) {
    throw new TypeError("telemetry token ages must satisfy 0 <= minAgeMs < maxAgeMs");
  }
  const token = request.headers.get(TELEMETRY_TOKEN_HEADER);
  const visitorToken = getCookie(request, VISITOR_COOKIE);
  if (!token || token.length > 1024 || !visitorToken) return false;
  const [payload, visitor] = await Promise.all([
    verifyVisitorToken(token, config.secret) as Promise<Partial<TelemetryToken> | null>,
    verifyVisitorCookie(visitorToken, config.secret),
  ]);
  if (!payload || !visitor || payload.kind !== "noskrap-telemetry" ||
    payload.id !== visitor.id || typeof payload.issuedAt !== "number") return false;
  const age = (config.now?.() ?? Date.now()) - payload.issuedAt;
  return age >= minAgeMs && age < maxAgeMs;
}

export async function signVisitorToken(
  payload: { id: string },
  secret: string,
): Promise<string> {
  validateSecrets(secret);
  if (typeof payload.id !== "string" || !payload.id) throw new TypeError("visitor id is required");
  const body = encodeJson(payload);
  const signature = await hmac(body, secret);
  return `${body}.${signature}`;
}

export async function verifyVisitorToken(
  token: string,
  secrets: string | string[],
): Promise<{ id: string } | null> {
  validateSecrets(secrets);
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;

  for (const secret of Array.isArray(secrets) ? secrets : [secrets]) {
    if (await verifyHmac(body, signature, secret)) {
      try {
        const payload = JSON.parse(base64UrlDecode(body));
        if (typeof payload.id === "string" && payload.id.length > 0) {
          return payload;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

// The same signer issues visitor cookies, request contexts and telemetry
// tokens. Only a plain visitor payload, without a `kind`, is a visitor cookie.
export async function verifyVisitorCookie(
  token: string,
  secrets: string | string[],
): Promise<{ id: string } | null> {
  const payload = await verifyVisitorToken(token, secrets);
  return payload && !("kind" in payload) ? payload : null;
}

async function signChallengePassToken(
  payload: { id: string; expiresAt: number },
  secret: string,
): Promise<string> {
  const body = encodeJson(payload);
  const signature = await hmac(body, secret);
  return `${body}.${signature}`;
}

async function verifyChallengePassToken(
  token: string,
  secrets: string | string[],
): Promise<{ id: string; expiresAt: number } | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;

  for (const secret of Array.isArray(secrets) ? secrets : [secrets]) {
    if (await verifyHmac(body, signature, secret)) {
      try {
        const payload = JSON.parse(base64UrlDecode(body));
        if (
          typeof payload.id === "string" &&
          typeof payload.expiresAt === "number"
        ) {
          return payload;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}
