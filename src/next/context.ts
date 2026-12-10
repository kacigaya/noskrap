import {
  type BotResult,
  type NoSkrapConfig,
  signVisitorToken,
  verifyVisitorToken,
} from "../core/index.js";

export const CONTEXT_HEADER = "x-noskrap-context";
const CONTEXT_TTL_MS = 30_000;

interface RequestContext {
  id: string;
  kind: "noskrap-request";
  method: string;
  urlHash: string;
  pathnameHash?: string;
  hosts: string[];
  rewritten?: true;
  expiresAt: number;
  cookie: string;
  result: Omit<BotResult, "headers" | "visitorId">;
}

export async function signContext(
  request: Request,
  result: BotResult,
  config: NoSkrapConfig,
  rewritten = false,
  // Node.js drops the forbidden Host header when a Request is rebuilt for a
  // rewrite, so the proxy passes the original value.
  host = request.headers.get("host"),
): Promise<string> {
  const { headers, visitorId, ...observation } = result;
  const context: RequestContext = {
    id: visitorId,
    kind: "noskrap-request",
    method: request.method,
    urlHash: await hashUrl(request.url),
    pathnameHash: await hashText(new URL(request.url).pathname),
    hosts: requestHosts(request.url, host),
    ...(rewritten ? { rewritten: true as const } : {}),
    expiresAt: (config.now?.() ?? Date.now()) + (config.contextTtlMs ?? CONTEXT_TTL_MS),
    cookie: headers.get("set-cookie")!,
    result: observation,
  };
  const secret = Array.isArray(config.secret) ? config.secret[0] : config.secret;
  return signVisitorToken(context, secret);
}

export async function readPageContext(
  headers: Headers,
  pathname: string,
  config: NoSkrapConfig,
): Promise<BotResult | null> {
  const token = headers.get(CONTEXT_HEADER);
  const host = headers.get("host");
  if (!token || token.length > 8192 || !host || /[\s/\\?#@]/.test(host)) return null;
  const context: unknown = await verifyVisitorToken(token, config.secret);
  if (!isContext(context)) return null;
  const now = config.now?.() ?? Date.now();
  if (context.pathnameHash !== await hashText(pathname) || !["GET", "HEAD"].includes(context.method) ||
    !context.hosts.includes(host.toLowerCase()) || context.expiresAt <= now ||
    context.expiresAt > now + (config.contextTtlMs ?? CONTEXT_TTL_MS) ||
    !headers.get("cookie")?.split(";").some(part => part.trim() === context.cookie.split(";")[0])) return null;
  return { ...context.result, visitorId: context.id, headers: new Headers({ "set-cookie": context.cookie }) };
}

export async function readContext(
  request: Request,
  config: NoSkrapConfig,
  requireRewriteDestination = false,
): Promise<BotResult | null> {
  const token = request.headers.get(CONTEXT_HEADER);
  if (!token || token.length > 8192) return null;
  const value: unknown = await verifyVisitorToken(token, config.secret);
  if (!isContext(value)) return null;
  const now = config.now?.() ?? Date.now();
  const urlHash = await hashUrl(request.url);
  if (
    (requireRewriteDestination && !value.rewritten) ||
    value.method !== request.method ||
    value.urlHash !== urlHash ||
    !requestHosts(request.url, request.headers.get("host")).some(host => value.hosts.includes(host)) ||
    value.expiresAt <= now || value.expiresAt > now + (config.contextTtlMs ?? CONTEXT_TTL_MS)
  ) return null;
  const visitorCookie = value.cookie.split(";")[0];
  if (!request.headers.get("cookie")?.split(";").some(part => part.trim() === visitorCookie)) {
    return null;
  }
  return {
    ...value.result,
    visitorId: value.id,
    headers: new Headers({ "set-cookie": value.cookie }),
  };
}

function isContext(value: unknown): value is RequestContext {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (
    record.kind !== "noskrap-request" || typeof record.id !== "string" ||
    typeof record.method !== "string" || typeof record.urlHash !== "string" ||
    (record.pathnameHash !== undefined && typeof record.pathnameHash !== "string") ||
    !Array.isArray(record.hosts) || record.hosts.length === 0 ||
    !record.hosts.every(host => typeof host === "string") ||
    (record.rewritten !== undefined && record.rewritten !== true) ||
    typeof record.expiresAt !== "number" || !Number.isFinite(record.expiresAt) ||
    typeof record.cookie !== "string" || !record.cookie.startsWith("noskrap_visitor=") ||
    /[\r\n]/.test(record.cookie) || typeof record.result !== "object" || record.result === null
  ) return false;
  const result = record.result as Record<string, unknown>;
  return typeof result.decision === "string" &&
    ["allow", "observe", "challenge", "block"].includes(result.decision) &&
    typeof result.score === "number" && Number.isFinite(result.score) &&
    result.score >= 0 && result.score <= 100 &&
    typeof result.challengePassed === "boolean" && typeof result.scoringAvailable === "boolean" &&
    Array.isArray(result.reasons) && result.reasons.every(isReason);
}

function isReason(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const reason = value as Record<string, unknown>;
  return typeof reason.ruleId === "string" && typeof reason.score === "number" &&
    Number.isFinite(reason.score) && reason.score >= 0;
}

// No single host is stable: Next.js gives the proxy a `localhost` URL with the
// real Host header, rewrites Host to the internal host before the destination
// runs, and Server Components see only the Host header. A context therefore
// records both hosts of the scored request, and a reader must share one.
function requestHosts(requestUrl: string, host: string | null): string[] {
  const urlHost = new URL(requestUrl).host;
  return [...new Set([host, urlHost].filter((value): value is string => Boolean(value))
    .map(value => value.toLowerCase()))];
}

async function hashUrl(requestUrl: string): Promise<string> {
  const { pathname, search } = new URL(requestUrl);
  return hashText(pathname + search);
}

async function hashText(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
