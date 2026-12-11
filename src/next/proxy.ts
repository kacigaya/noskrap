import { validateConfig, scoreRequest } from "../core/index.js";
import { matchRoute } from "../core/config.js";
import { validateDeadline, withDeadline } from "../internal/deadline.js";
import { CONTEXT_HEADER, readContext, signContext } from "./context.js";
import type { NoSkrapProxyConfig } from "./types.js";

export function createNoSkrapProxy(config: NoSkrapProxyConfig) {
  validateConfig(config);
  validateDeadline(config.onDecisionTimeoutMs, "onDecisionTimeoutMs");
  if (config.rewrite !== undefined && typeof config.rewrite !== "function") throw new TypeError("rewrite must be a function");
  if (config.recoveryRoutes?.some(path =>
    typeof path !== "string" || !path.startsWith("/") ||
    path.startsWith("//") || /[?#\\]/.test(path)
  )) {
    throw new TypeError("recoveryRoutes must contain absolute URL paths");
  }
  return async function noSkrapProxy(
    request: Request,
  ): Promise<Response> {
    const { NextResponse } = await import("next/server");
    const pathname = new URL(request.url).pathname;
    if (config.recoveryRoutes?.some(path => samePath(pathname, path))) {
      const headers = new Headers(request.headers);
      headers.delete(CONTEXT_HEADER);
      return NextResponse.next({ request: { headers } });
    }
    const destination = config.rewrite?.(request);
    if (destination && (destination.origin !== new URL(request.url).origin || destination.hash)) {
      throw new TypeError("rewrite must return a same-origin URL without a fragment");
    }
    const scoredRequest = destination ? new Request(destination, {
      method: request.method, headers: request.headers, signal: request.signal,
    }) : request;
    // Next.js may run the proxy again after an internal rewrite. Only a
    // verified rewrite context bound to this destination can skip scoring.
    const reused = config.rewrite && !destination
      ? await readContext(scoredRequest, config, true) : null;
    const decision = reused ?? await scoreRequest(scoredRequest, config);
    if (config.onDecision && !reused) {
      try {
        const { score, reasons, challengePassed, scoringAvailable } = decision;
        const onDecision = config.onDecision;
        await withDeadline(signal => onDecision(
          {
            decision: decision.decision,
            score,
            reasons,
            challengePassed,
            scoringAvailable,
          },
          request, signal,
        ), config.onDecisionTimeoutMs ?? 1000, request.signal);
      } catch (error) {
        console.error("NoSkrap onDecision failed", error);
      }
    }
    const failureMode = config.storageFailureMode ??
      (config.mode === "enforce" ? "closed" : "open");
    if (!decision.scoringAvailable && failureMode === "closed") {
      return Response.json({ error: "scoring unavailable" }, {
        status: 503, headers: decision.headers,
      });
    }

    if (config.mode === "enforce" && decision.decision === "block") {
      return new Response("Forbidden", {
        status: 403,
        headers: decision.headers,
      });
    }

    // The challenge page usually sits inside the proxy matcher, so redirecting
    // a challenged visitor who is already on it would loop forever and they
    // could never solve the challenge.
    if (
      config.mode === "enforce" &&
      decision.decision === "challenge" &&
      config.challengePath &&
      !samePath(
        new URL(request.url).pathname,
        new URL(config.challengePath, request.url).pathname,
      )
    ) {
      const redirectUrl = new URL(config.challengePath, request.url);
      redirectUrl.searchParams.set("next", safeReturnTarget(request.url));
      if (!isNavigation(request) || matchRoute(destination?.pathname ?? pathname, config)?.policy === "apiRoutes") {
        return Response.json({
          error: "challenge required", challengeUrl: redirectUrl.href,
        }, { status: 403, headers: decision.headers });
      }
      const response = NextResponse.redirect(redirectUrl, {
        status: request.method === "GET" || request.method === "HEAD" ? 307 : 303,
      });
      copySetCookie(decision.headers, response.headers);
      return response;
    }

    const headers = new Headers(request.headers);
    headers.set(CONTEXT_HEADER, await signContext(scoredRequest, decision, config, Boolean(destination), request.headers.get("host")));
    const visitorCookie = decision.headers.get("set-cookie")!.split(";")[0];
    const otherCookies = (headers.get("cookie") ?? "").split(";").filter(part =>
      !part.trim().startsWith("noskrap_visitor=") && part.trim()
    );
    headers.set("cookie", [...otherCookies, visitorCookie].join("; "));
    const response = destination
      ? NextResponse.rewrite(destination, { request: { headers } })
      : NextResponse.next({ request: { headers } });
    copySetCookie(decision.headers, response.headers);
    return response;
  };
}

// Next.js serves a route with or without a trailing slash depending on
// `trailingSlash`, so both spellings have to compare equal.
function samePath(a: string, b: string): boolean {
  return stripTrailingSlash(a) === stripTrailingSlash(b);
}

function stripTrailingSlash(path: string): string {
  return path.replace(/\/+$/, "") || "/";
}

function isNavigation(request: Request): boolean {
  const mode = request.headers.get("sec-fetch-mode");
  if (mode) return mode === "navigate";
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") ||
    ((request.method === "GET" || request.method === "HEAD") &&
      !accept.includes("application/json"));
}

// The challenge page gets this back as `next` and will redirect to it, so it
// must stay same-origin whatever path the client asked for: a request path of
// `//evil.com/x` is protocol-relative and would leave the site. One leading
// slash keeps it a plain absolute path. The query is part of what the visitor
// asked for; the hash never reaches the server.
function safeReturnTarget(requestUrl: string): string {
  const { pathname, search } = new URL(requestUrl);
  return `/${pathname.replace(/^\/+/, "")}${search}`;
}

function copySetCookie(from: Headers, to: Headers): void {
  const cookie = from.get("set-cookie");
  if (cookie) to.append("set-cookie", cookie);
}
