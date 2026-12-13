import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryBotStorage, recordTelemetry, scoreRequest, signVisitorToken, validateConfig } from "./index.js";

const secret = "controls-test-secret-at-least-32-bytes";

test("unattended page views are opt-in, protected HTML GETs, and reset after telemetry", async () => {
  let now = 0;
  const config = { secret, storage: new MemoryBotStorage(() => now), now: () => now,
    protectedRoutes: ["/products"], maxPageViewsWithoutInteraction: 2 };
  const cookie = `noskrap_visitor=${await signVisitorToken({ id: "reader" }, secret)}`;
  const page = () => new Request("https://example.test/products/1", { headers: { cookie, accept: "text/html", "user-agent": "Mozilla/5.0" } });
  const unattended = async () => (await scoreRequest(page(), config)).reasons.some(reason => reason.ruleId === "behavior.noPageInteraction");
  assert.equal(await unattended(), false);
  assert.equal(await unattended(), false);
  assert.equal(await unattended(), true);
  now = 1;
  await recordTelemetry(page(), config, { interacted: true });
  assert.equal(await unattended(), false);
  now = 600001;
  assert.equal(await unattended(), false);
  assert.equal(await unattended(), false);
  assert.equal(await unattended(), true);
  for (const request of [
    new Request("https://example.test/products/1", { headers: { cookie, accept: "application/json" } }),
    new Request("https://example.test/products/1", { method: "HEAD", headers: { cookie, accept: "text/html" } }),
    new Request("https://example.test/public", { headers: { cookie, accept: "text/html" } }),
  ]) assert.equal((await scoreRequest(request, config)).reasons.some(reason => reason.ruleId === "behavior.noPageInteraction"), false);
  assert.equal((await scoreRequest(page(), { ...config, maxPageViewsWithoutInteraction: undefined })).reasons.some(reason => reason.ruleId === "behavior.noPageInteraction"), false);
});

test("unattended page tracking respects disabled rules and does not allocate cookie-less counters", async () => {
  const config = { secret, protectedRoutes: ["/"], maxPageViewsWithoutInteraction: 1,
    rules: [{ id: "rate.routeBurst", enabled: false }, { id: "behavior.cookieChurn", enabled: false }],
    storage: { getVisitor: async () => { throw new Error("unexpected read"); },
      setVisitor: async () => { throw new Error("unexpected write"); },
      incrementCounter: async () => { throw new Error("unexpected count"); } } };
  const request = new Request("https://example.test/", { headers: { accept: "text/html" } });
  assert.equal((await scoreRequest(request, config)).scoringAvailable, true);
  request.headers.set("cookie", `noskrap_visitor=${await signVisitorToken({ id: "reader" }, secret)}`);
  assert.equal((await scoreRequest(request, { ...config, rules: [...config.rules,
    { id: "behavior.noPageInteraction", enabled: false }, { id: "behavior.noTelemetry", enabled: false }] })).scoringAvailable, true);
});

test("custom signals receive cancellation, follow rules, and cap the total score", async () => {
  let received: AbortSignal | undefined;
  const config = { secret, storage: new MemoryBotStorage(), signals: (_request: Request, signal: AbortSignal) => {
    received = signal;
    return [{ ruleId: "custom.reputation", score: 40 }, { ruleId: "custom.network", score: 80 }];
  } };
  const request = new Request("https://example.test/api");
  assert.equal((await scoreRequest(request, config)).score, 100);
  assert.equal(received?.aborted, false);
  const overridden = await scoreRequest(request, { ...config, rules: [
    { id: "custom.reputation", score: 5 }, { id: "custom.network", enabled: false },
  ] });
  assert.deepEqual(overridden.reasons, [{ ruleId: "custom.reputation", score: 5 }]);
});

test("invalid custom signals and timeouts make scoring unavailable", async () => {
  for (const reasons of [
    [{ ruleId: "browser.automationUa", score: 1 }], [{ ruleId: "custom.bad", score: NaN }],
    [{ ruleId: "custom.bad", score: -1 }], [{ ruleId: "custom.bad", score: 101 }],
    [{ ruleId: "custom.same", score: 1 }, { ruleId: "custom.same", score: 2 }],
    Array.from({ length: 33 }, (_, index) => ({ ruleId: `custom.r${index}`, score: 1 })),
  ]) {
    const result = await scoreRequest(new Request("https://example.test/"), { secret, storage: new MemoryBotStorage(), signals: () => reasons });
    assert.equal(result.scoringAvailable, false);
    assert.deepEqual(result.reasons, []);
  }
  let cancelled = false;
  const result = await scoreRequest(new Request("https://example.test/"), {
    secret, storage: new MemoryBotStorage(), signalsTimeoutMs: 10,
    signals: (_request, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => { cancelled = true; reject(signal.reason); }, { once: true });
    }),
  });
  assert.equal(result.scoringAvailable, false);
  assert.equal(cancelled, true);
});

test("automation patterns extend built-ins without mutable global regex state", async () => {
  const pattern = /MyCrawler/gi;
  pattern.lastIndex = 4;
  const config = { secret, storage: new MemoryBotStorage(), automationUserAgents: [pattern] };
  for (const agent of ["MyCrawler/1", "MyCrawler/1", "curl/8"]) {
    assert.equal((await scoreRequest(new Request("https://example.test/", { headers: { "user-agent": agent } }), config)).score, 30);
  }
  assert.equal(pattern.lastIndex, 4);
});

test("browser and API prefixes normalize, prefer longest matches, and reject equal conflicts", async () => {
  const config = { secret, storage: new MemoryBotStorage(), protectedRoutes: ["/shop/"],
    browserRoutes: ["/shop/admin/"], apiRoutes: ["/shop/admin/api/"] };
  const curl = (path: string) => new Request(`https://example.test${path}`, { headers: { "user-agent": "curl/8" } });
  assert.equal((await scoreRequest(curl("/shop/item"), config)).score, 45);
  assert.equal((await scoreRequest(curl("/shop/admin/item"), config)).score, 75);
  assert.equal((await scoreRequest(curl("/shop/admin/api/item"), config)).score, 30);
  assert.equal((await scoreRequest(curl("/shop/administrator"), config)).score, 45);
  assert.throws(() => validateConfig({ secret, apiRoutes: ["relative"] }));
  assert.throws(() => validateConfig({ secret, browserRoutes: ["/same"], apiRoutes: ["/same/"] }));
});

test("browser automation reaches the challenge threshold without relying on cookies or Accept", async () => {
  const config = { secret, storage: new MemoryBotStorage(), browserRoutes: ["/"],
    thresholds: { observe: 30, challenge: 70, block: 95 }, automationUserAgents: [/TestClient/] };
  const cookie = `noskrap_visitor=${await signVisitorToken({ id: "reader" }, secret)}`;
  const headers = { cookie, "user-agent": "TestClient", accept: "application/json" };
  const request = new Request("https://example.test/", { headers });
  const result = await scoreRequest(request, config);
  assert.equal(result.decision, "challenge");
  assert.deepEqual(result.reasons, [{ ruleId: "browser.automationUa", score: 70 }]);
  assert.equal((await scoreRequest(request, { ...config, verifyCrawler: () => true })).score, 30);
  assert.equal((await scoreRequest(request, { ...config, rules: [{ id: "browser.automationUa", score: 10 }] })).score, 10);
  const preflight = new Request(request.url, { method: "OPTIONS", headers: { ...headers, "access-control-request-method": "POST" } });
  assert.equal((await scoreRequest(preflight, config)).score, 30);
});

test("API writes skip browser requirements and retain automation and custom signals", async () => {
  const request = new Request("https://example.test/api/search", { method: "POST", headers: { "user-agent": "curl/8" } });
  const result = await scoreRequest(request, { secret, browserRoutes: ["/"], apiRoutes: ["/api"],
    signals: () => [{ ruleId: "custom.risk", score: 5 }] });
  assert.deepEqual(result.reasons, [{ ruleId: "browser.automationUa", score: 30 }, { ruleId: "custom.risk", score: 5 }]);
});

test("verified crawlers skip browser header checks but keep rate and custom policy", async () => {
  const request = new Request("https://example.test/products", { headers: {
    accept: "text/html", "user-agent": "Mozilla/5.0 Chrome/120.0 Googlebot/2.1",
  } });
  const config = { secret, protectedRoutes: ["/products"], storage: new MemoryBotStorage() };
  assert.equal((await scoreRequest(request, config)).score, 80);
  const verified = await scoreRequest(request, { ...config, verifyCrawler: () => true,
    signals: () => [{ ruleId: "custom.policy", score: 60 }] });
  assert.deepEqual(verified.reasons, [
    { ruleId: "behavior.noCookieContinuity", score: 15 }, { ruleId: "custom.policy", score: 60 },
  ]);
  assert.equal((await scoreRequest(request, { ...config, verifyCrawler: () => { throw new Error("DNS down"); } })).score, 80);
});

test("sliding counters retain a boundary burst, decay, and handle backward clocks conservatively", async () => {
  let now = 59000;
  const storage = new MemoryBotStorage(() => now);
  for (let count = 1; count <= 30; count++) assert.equal(await storage.incrementCounter("reader", 60), count);
  now = 60000;
  assert.equal(await storage.incrementCounter("reader", 60), 31);
  now = 90000;
  assert.equal(await storage.incrementCounter("reader", 60), 17);
  now = 59000;
  assert.equal(await storage.incrementCounter("reader", 60), 33);
  now = 240000;
  assert.equal(await storage.incrementCounter("reader", 60), 1);
});

test("new control options reject invalid limits at setup", () => {
  for (const value of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => validateConfig({ secret, maxPageViewsWithoutInteraction: value }), /positive safe integer/);
  }
  assert.throws(() => validateConfig({ secret, signalsTimeoutMs: 0 }), /signalsTimeoutMs/);
  assert.throws(() => validateConfig({ secret, crawlerTimeoutMs: 0 }), /crawlerTimeoutMs/);
});

test("repeated observe decisions escalate per visitor and per trusted IP within a window", async () => {
  let now = 0;
  const storage = new MemoryBotStorage(() => now);
  const config = { secret, storage, now: () => now };
  const cookie = `noskrap_visitor=${await signVisitorToken({ id: "repeat" }, secret)}`;
  const curl = (headers: Record<string, string> = {}) => new Request("https://example.test/", { headers: { "user-agent": "curl/8", ...headers } });
  const scores = [];
  for (let index = 0; index < 6; index += 1) scores.push((await scoreRequest(curl({ cookie }), config)).score);
  assert.deepEqual(scores, [30, 30, 30, 30, 30, 60]);
  assert.equal((await scoreRequest(new Request("https://example.test/", { headers: { cookie } }), config)).score, 0);
  now = 30 * 60 * 1000;
  assert.equal((await scoreRequest(curl({ cookie }), config)).score, 30);
  const ipConfig = { ...config, getClientIp: () => "203.0.113.5", rules: [{ id: "rate.routeBurst", enabled: false }, { id: "behavior.cookieChurn", enabled: false }] };
  const ipScores = [];
  for (let index = 0; index < 21; index += 1) ipScores.push((await scoreRequest(curl(), ipConfig)).score);
  assert.equal(ipScores[19], 30);
  assert.equal(ipScores[20], 60);
  const disabled = { ...config, rules: [{ id: "behavior.repeatedObserve", enabled: false }],
    storage: { getVisitor: async () => null, setVisitor: async () => {}, incrementCounter: async () => { throw new Error("unexpected count"); } } };
  assert.deepEqual((await scoreRequest(curl({ cookie }), disabled)).reasons, [{ ruleId: "browser.automationUa", score: 30 }]);
  const failing = await scoreRequest(curl({ cookie }), { ...config, storage: { getVisitor: async () => null, setVisitor: async () => {},
    incrementCounter: async () => { throw new Error("offline"); } } });
  assert.equal(failing.scoringAvailable, false);
  assert.equal(failing.score, 30);
});

test("never-tracked visitors gain noTelemetry, and with repeated observes reach challenge", async () => {
  let now = 0;
  const storage = new MemoryBotStorage(() => now);
  const config = { secret, storage, now: () => now, protectedRoutes: ["/products"], maxPageViewsWithoutInteraction: 2 };
  const page = async (id: string) => new Request("https://example.test/products/1", {
    headers: { cookie: `noskrap_visitor=${await signVisitorToken({ id }, secret)}`, accept: "text/html", "accept-language": "en", "user-agent": "Mozilla/5.0" } });
  const ids = async (id: string) => (await scoreRequest(await page(id), config)).reasons.map(reason => reason.ruleId);
  assert.deepEqual(await ids("never"), []);
  assert.deepEqual(await ids("never"), []);
  assert.deepEqual(await ids("never"), ["behavior.noPageInteraction", "behavior.noTelemetry"]);
  const scores = [];
  for (let index = 0; index < 6; index += 1) scores.push((await scoreRequest(await page("never"), config)).score);
  assert.deepEqual(scores, [50, 50, 50, 50, 80, 80]);
  await recordTelemetry(await page("idle"), config, { interacted: true });
  await recordTelemetry(await page("expired"), config, { interacted: true });
  now = 60 * 60 * 1000;
  for (let index = 0; index < 2; index += 1) await ids("idle");
  assert.deepEqual(await ids("idle"), ["behavior.noPageInteraction"]);
  now = 26 * 60 * 60 * 1000;
  for (let index = 0; index < 2; index += 1) await ids("expired");
  assert.deepEqual(await ids("expired"), ["behavior.noPageInteraction", "behavior.noTelemetry"]);
  const disabled = { ...config, rules: [{ id: "behavior.noTelemetry", enabled: false }] };
  for (let index = 0; index < 2; index += 1) await scoreRequest(await page("off"), disabled);
  assert.deepEqual((await scoreRequest(await page("off"), disabled)).reasons.map(reason => reason.ruleId), ["behavior.noPageInteraction"]);
});

test("prefetches use separate route counters with higher limits", async () => {
  const storage = new MemoryBotStorage(() => 1000);
  const config = { secret, storage, rules: [{ id: "behavior.repeatedObserve", enabled: false }] };
  const cookie = `noskrap_visitor=${await signVisitorToken({ id: "prefetcher" }, secret)}`;
  const burst = async (headers: Record<string, string>) =>
    (await scoreRequest(new Request("https://example.test/products", { headers: { cookie, ...headers } }), config)).reasons.map(reason => reason.ruleId);
  let last: string[] = [];
  for (let index = 0; index < 120; index += 1) last = await burst({ "next-router-prefetch": "1" });
  assert.deepEqual(last, []);
  assert.deepEqual(await burst({ "next-router-segment-prefetch": "/_tree" }), ["rate.routeBurst"]);
  assert.deepEqual(await burst({ "sec-purpose": "prefetch" }), ["rate.routeBurst"]);
  for (let index = 0; index < 30; index += 1) last = await burst({});
  assert.deepEqual(last, []);
  assert.deepEqual(await burst({}), ["rate.routeBurst"]);
});
