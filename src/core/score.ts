import { BotStorageError } from "./types.js";
import type { BotDecision, BotReason, BotResult, NoSkrapConfig } from "./types.js";
import { DEFAULT_THRESHOLDS, HEAVY_BURST_FACTOR, INTERACTION_TTL_MS, IP_BURST_LIMIT, NEW_VISITOR_LIMIT, PREFETCH_BURST_FACTOR, RATE_WINDOW_SECONDS, REPEATED_OBSERVE_IP_LIMIT, REPEATED_OBSERVE_LIMIT, REPEATED_OBSERVE_WINDOW_SECONDS, VISITOR_BURST_LIMIT, VISITOR_COOKIE, isCustomReason, validateConfig } from "./config.js";
import { AUTOMATION_UA, claimedBrowser, hasVendorBrand, isHtmlNavigation, isPreflight, isPrefetch, isTrustworthyOrigin, isUnsafeMethod, sendsClientHints } from "./signals.js";
import { verifyChallengePass, verifyVisitorCookie, visitorHeaders } from "./tokens.js";
import { getDefaultStorage } from "./memory-storage.js";
import { createId } from "../internal/crypto.js";
import { getCookie } from "../internal/cookies.js";
import { withDeadline } from "../internal/deadline.js";

export async function scoreRequest(
  request: Request,
  config: NoSkrapConfig,
): Promise<BotResult> {
  validateConfig(config);
  const now = config.now?.() ?? Date.now();
  const storage = config.storage ?? getDefaultStorage();
  const thresholds = config.thresholds ?? DEFAULT_THRESHOLDS;
  const token = getCookie(request, VISITOR_COOKIE);
  const tokenPayload = token
    ? await verifyVisitorCookie(token, config.secret)
    : null;
  const visitorId = tokenPayload?.id ?? createId();

  const reasons: BotReason[] = [];
  const addReason = (ruleId: string, score: number) => {
    const configuredScore = ruleScore(config, ruleId, score);
    if (configuredScore > 0) reasons.push({ ruleId, score: configuredScore });
  };

  const url = new URL(request.url);
  const protectedRoute = matchingProtectedRoute(
    url.pathname,
    config.protectedRoutes,
  );
  const isProtected = protectedRoute !== null;
  const headers = request.headers;
  const userAgent = headers.get("user-agent") ?? "";
  const accept = headers.get("accept") ?? "";
  const acceptLanguage = headers.get("accept-language") ?? "";
  const secFetchMode = headers.get("sec-fetch-mode") ?? "";
  const secFetchSite = headers.get("sec-fetch-site") ?? "";
  const clientPlatform = headers.get("sec-ch-ua-platform") ?? "";
  let verifiedCrawler = false;
  if (config.verifyCrawler) {
    try {
      verifiedCrawler = await withDeadline(signal => config.verifyCrawler!(request, signal),
        config.crawlerTimeoutMs ?? 1500, request.signal) === true;
    } catch { /* DNS failure keeps the normal browser checks. */ }
  }

  if (!verifiedCrawler && isHtmlNavigation(request) && (!userAgent || !accept || !acceptLanguage)) {
    addReason("headers.missingBrowserHeaders", 25);
  }

  if (AUTOMATION_UA.test(userAgent) || config.automationUserAgents?.some(pattern =>
    new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).test(userAgent))) {
    addReason("browser.automationUa", 30);
  }

  // Browsers send these headers only to potentially trustworthy origins, so
  // plain HTTP deployments skip the checks instead of flagging every visitor.
  if (!verifiedCrawler && isTrustworthyOrigin(url)) {
    const browser = claimedBrowser(userAgent);
    if (browser && !secFetchMode) {
      addReason("headers.missingFetchMetadata", 25);
    }
    const brands = headers.get("sec-ch-ua");
    if (browser === "chromium" && brands === null && sendsClientHints(request, userAgent)) {
      addReason("headers.missingClientHints", 15);
    } else if (browser === "chromium" && brands !== null && !hasVendorBrand(brands)) {
      addReason("headers.unbrandedChromium", 10);
    }
  }

  if (
    !verifiedCrawler && clientPlatform &&
    /Android|iPhone|iPad/i.test(userAgent) !==
      /Android|iOS/i.test(clientPlatform)
  ) {
    addReason("headers.uaClientHintsMismatch", 15);
  }

  if (
    isProtected &&
    isUnsafeMethod(request.method) &&
    (!secFetchMode || secFetchSite === "none")
  ) {
    addReason("headers.badFetchMetadata", 20);
  }

  // CORS preflights never carry cookies, so they say nothing about continuity.
  const preflight = isPreflight(request);
  if (!tokenPayload && isProtected && !preflight) {
    addReason("behavior.noCookieContinuity", 15);
  }

  // rate.heavyBurst escalates rate.routeBurst; disabling the base rule stops
  // counting altogether.
  const rateEnabled = ruleScore(config, "rate.routeBurst", 35) > 0;
  const interactionEnabled = ruleScore(config, "behavior.noRecentInteraction", 30) > 0;
  const churnEnabled = ruleScore(config, "behavior.cookieChurn", 20) > 0;
  const countNewVisitor = churnEnabled && !tokenPayload && !preflight;
  const pageTracked = tokenPayload !== null && config.maxPageViewsWithoutInteraction !== undefined &&
    isProtected && isHtmlNavigation(request);
  const pageEnabled = pageTracked && ruleScore(config, "behavior.noPageInteraction", 30) > 0;
  const telemetryEnabled = pageTracked && ruleScore(config, "behavior.noTelemetry", 20) > 0;
  const repeatEnabled = ruleScore(config, "behavior.repeatedObserve", 30) > 0;
  const ip = rateEnabled || countNewVisitor || repeatEnabled
    ? config.getClientIp?.(request)?.trim() : undefined;
  const routeKey = protectedRoute ?? "*";
  const prefetch = isPrefetch(request);
  const rateScope = prefetch ? "prefetch:" : "";
  const burstScale = prefetch ? PREFETCH_BURST_FACTOR : 1;
  let scoringAvailable = true;
  try {
    const [existing, ipCount, visitorCount, newVisitorCount] = await storageOperation(
      signal => Promise.all([
        tokenPayload && ((interactionEnabled && isProtected && isUnsafeMethod(request.method)) || pageEnabled || telemetryEnabled)
          ? storage.getVisitor(visitorId, signal)
          : Promise.resolve(null),
        rateEnabled && ip ? storage.incrementCounter(`${rateScope}ip:${ip}:${routeKey}`, RATE_WINDOW_SECONDS, signal) : Promise.resolve(0),
        rateEnabled && tokenPayload ? storage.incrementCounter(`${rateScope}visitor:${visitorId}:${routeKey}`, RATE_WINDOW_SECONDS, signal) : Promise.resolve(0),
        // A client that drops its cookie restarts the per-visitor counter, so
        // count fresh visitor IDs per IP across all routes instead.
        countNewVisitor && ip ? storage.incrementCounter(`new:${ip}`, RATE_WINDOW_SECONDS, signal) : Promise.resolve(0),
      ]),
      config, request.signal,
    );
    const interaction = existing?.lastInteractionAt;
    const noInteraction = interaction === undefined || interaction > now || now - interaction >= INTERACTION_TTL_MS;
    if (
      interactionEnabled && isProtected && isUnsafeMethod(request.method) &&
      noInteraction
    ) {
      addReason("behavior.noRecentInteraction", 30);
    }
    const countViews = pageEnabled && noInteraction;
    const countUntracked = telemetryEnabled && interaction === undefined;
    if (countViews || countUntracked) {
      const [views, untrackedViews] = await storageOperation(signal => Promise.all([
        countViews ? storage.incrementCounter(
          `unattended:${visitorId}:${interaction ?? "none"}:${routeKey}`, INTERACTION_TTL_MS / 1000, signal,
        ) : Promise.resolve(0),
        countUntracked ? storage.incrementCounter(`untracked:${visitorId}`, INTERACTION_TTL_MS / 1000, signal) : Promise.resolve(0),
      ]), config, request.signal);
      if (views > config.maxPageViewsWithoutInteraction!) addReason("behavior.noPageInteraction", 30);
      if (untrackedViews > config.maxPageViewsWithoutInteraction!) addReason("behavior.noTelemetry", 20);
    }
    if (ipCount > IP_BURST_LIMIT * burstScale || visitorCount > VISITOR_BURST_LIMIT * burstScale) {
      addReason("rate.routeBurst", 35);
    }
    if (
      ipCount > IP_BURST_LIMIT * burstScale * HEAVY_BURST_FACTOR ||
      visitorCount > VISITOR_BURST_LIMIT * burstScale * HEAVY_BURST_FACTOR
    ) {
      addReason("rate.heavyBurst", 30);
    }
    if (newVisitorCount > NEW_VISITOR_LIMIT) addReason("behavior.cookieChurn", 20);
  } catch (error) {
    if (!(error instanceof BotStorageError)) throw error;
    scoringAvailable = false;
  }

  if (config.signals) {
    try {
      const custom: unknown = await withDeadline(signal => config.signals!(request, signal),
        config.signalsTimeoutMs ?? 1000, request.signal);
      if (!Array.isArray(custom) || custom.length > 32) throw new TypeError("signals must return at most 32 custom reasons");
      const seen = new Set<string>();
      for (const reason of custom) {
        if (!isCustomReason(reason) || seen.has(reason.ruleId)) throw new TypeError("signals require unique custom rule IDs and finite scores from 0 to 100");
        seen.add(reason.ruleId);
      }
      for (const reason of custom) if (isCustomReason(reason)) addReason(reason.ruleId, reason.score);
    } catch {
      scoringAvailable = false;
    }
  }

  const total = () => Math.min(100, reasons.reduce((sum, reason) => sum + reason.score, 0));
  if (repeatEnabled && scoringAvailable && (tokenPayload || ip) && total() > 0 &&
    decisionForScore(total(), thresholds) !== "allow") {
    try {
      const [visitorObserved, ipObserved] = await storageOperation(signal => Promise.all([
        tokenPayload ? storage.incrementCounter(`observed:${visitorId}`, REPEATED_OBSERVE_WINDOW_SECONDS, signal) : Promise.resolve(0),
        ip ? storage.incrementCounter(`observed-ip:${ip}`, REPEATED_OBSERVE_WINDOW_SECONDS, signal) : Promise.resolve(0),
      ]), config, request.signal);
      if (visitorObserved > REPEATED_OBSERVE_LIMIT || ipObserved > REPEATED_OBSERVE_IP_LIMIT) {
        addReason("behavior.repeatedObserve", 30);
      }
    } catch (error) {
      if (!(error instanceof BotStorageError)) throw error;
      scoringAvailable = false;
    }
  }
  const score = total();
  const responseHeaders = await visitorHeaders(visitorId, config.secret);
  const decision = decisionForScore(score, thresholds);
  const challengePassed =
    decision === "challenge" && await verifyChallengePass(request, config);

  return {
    decision: challengePassed ? "allow" : decision,
    score,
    reasons,
    visitorId,
    challengePassed,
    scoringAvailable,
    headers: responseHeaders,
  };
}

export async function storageOperation<T>(operation: (signal: AbortSignal) => Promise<T>, config: NoSkrapConfig, signal: AbortSignal): Promise<T> {
  try {
    return await withDeadline(operation, config.storageTimeoutMs ?? 1000, signal);
  } catch (error) {
    throw new BotStorageError(error);
  }
}

export function decisionForScore(
  score: number,
  thresholds = DEFAULT_THRESHOLDS,
): BotDecision {
  if (score >= thresholds.block) return "block";
  if (score >= thresholds.challenge) return "challenge";
  if (score >= thresholds.observe) return "observe";
  return "allow";
}

function matchingProtectedRoute(
  pathname: string,
  protectedRoutes: string[] = [],
): string | null {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  let match: string | null = null;
  for (const path of protectedRoutes) {
    const route = path.replace(/\/+$/, "") || "/";
    if (
      (route === "/" || normalizedPath === route || normalizedPath.startsWith(`${route}/`)) &&
      (match === null || route.length > match.length)
    ) match = route;
  }
  return match;
}

function ruleScore(
  config: NoSkrapConfig,
  ruleId: string,
  fallback: number,
): number {
  const rule = config.rules?.find((item) => item.id === ruleId);
  if (rule?.enabled === false) return 0;
  return rule?.score ?? fallback;
}
