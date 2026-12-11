// HTTP libraries and automation tools. Declared crawlers are not listed so
// search engines keep their reputation; score them with your own rules.
export const AUTOMATION_UA = new RegExp([
  "HeadlessChrome", "PhantomJS", "Puppeteer", "Playwright", "curl", "wget",
  "python-requests", "python-urllib", "python-httpx", "aiohttp", "Scrapy",
  "Go-http-client", "node-fetch", "undici", "axios/", "okhttp",
  "Apache-HttpClient", "libwww-perl", "PostmanRuntime", "^Java/", "^node$",
  "^Bun/", "^Deno/",
].join("|"), "i");

export function isHtmlNavigation(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "";
  const mode = request.headers.get("sec-fetch-mode") ?? "";
  return (
    request.method === "GET" &&
    (accept.includes("text/html") || mode === "navigate")
  );
}

export function isTrustworthyOrigin(url: URL): boolean {
  const host = url.hostname;
  return url.protocol === "https:" || host === "localhost" ||
    host.endsWith(".localhost") || host === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function isPreflight(request: Request): boolean {
  return request.method === "OPTIONS" && request.headers.has("access-control-request-method");
}

// CORS preflights never carry Client Hints, and Android WebView added them in
// version 116. Both still send Sec-Fetch-*, so only this check is skipped.
export function sendsClientHints(request: Request, userAgent: string): boolean {
  if (isPreflight(request)) return false;
  const webView = /; wv\).*Chrome\/(\d+)/.exec(userAgent);
  return !webView || Number(webView[1]) >= 116;
}

// Versions that send Sec-Fetch-* (Chromium 80, Firefox 90, Safari 16.4) and,
// for Chromium, Sec-CH-UA (89). Older or unknown agents return null so the
// header checks never penalize a browser that cannot send them.
export function claimedBrowser(userAgent: string): "chromium" | "firefox" | "safari" | null {
  const chromium = /(?:Chrome|Chromium)\/(\d+)/.exec(userAgent);
  if (chromium) return Number(chromium[1]) >= 89 ? "chromium" : null;
  const firefox = /Firefox\/(\d+)/.exec(userAgent);
  if (firefox) return Number(firefox[1]) >= 90 ? "firefox" : null;
  const safari = /Version\/(\d+)(?:\.(\d+))?.*Safari\//.exec(userAgent);
  if (safari && !/CriOS|FxiOS|EdgiOS/.test(userAgent)) {
    const major = Number(safari[1]);
    const minor = Number(safari[2] ?? 0);
    return major > 16 || (major === 16 && minor >= 4) ? "safari" : null;
  }
  return null;
}

// Branded Chromium builds (Chrome, Edge, Opera, Brave, Samsung Internet)
// name themselves in Sec-CH-UA. Bare Chromium and automation builds list only
// "Chromium" and a GREASE brand such as "Not_A Brand".
export function hasVendorBrand(header: string): boolean {
  return [...header.matchAll(/"([^"]*)"\s*;\s*v=/g)].some(([, brand]) =>
    brand !== "Chromium" && !/^Not.?A.?Brand$/i.test(brand));
}

export function isPrefetch(request: Request): boolean {
  const headers = request.headers;
  return headers.get("next-router-prefetch") === "1" || headers.has("next-router-segment-prefetch") ||
    /prefetch/i.test(headers.get("sec-purpose") ?? headers.get("purpose") ?? "");
}

export function isUnsafeMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}
