# Benchmark

We scraped a NoSkrap-protected Next.js 16 store with every WebSkrap mode, plain HTTP clients and a human-driven Chrome, and recorded what NoSkrap stopped, what it missed, and what it cost.

The benchmark and the demo app live in the repository's `bench/` directory. Every number on this page comes from the runner's `summary.json`, from a run on 2026-12-11: 216 scenario runs, 3 repetitions each, seed 7. The run used NoSkrap 0.7.0 with the escalation rules and challenge-pass limits from [#32](https://github.com/kacigaya/noskrap/pull/32). [Changes since 0.7.0](#changes-since-070) compares it with the 0.7.0 run from 2026-12-10.

## Results at a glance

- **Built-in rules now hold headless Chrome to 18% of the target items.** Default headless Chrome sends `HeadlessChrome`, and `behavior.repeatedObserve` turns its repeated `observe` decisions into challenges. With 0.7.0 it scraped 47%.
- **Scores now add up.** The WebSkrap CLI fell from 100% to 40%, a fresh browser session per page fell to 67%, and spoofed Chrome headers fell to 75%.
- **Hiding the headless User-Agent still gets most pages.** Masked UA, virtual display, stealth settings and the mobile profile scraped 80% with built-in rules. A run has only 15 items, so rules that need several suspicious requests stop only the last pages.
- **Custom fingerprint signals cut stealth modes to 40% to 67%.** They use the `signals` option.
- **No human request was flagged or blocked: 0 of 1,440.** Link prefetches now have their own rate counters, which removed the two flags from 0.7.0.
- **Proxy scoring cost 1.4 ms per request (p50) in both protected profiles.** The whole host was slower in this run: unprotected pages also went from 9.0 ms to 14.9 ms (p50).

## Setup

| Item | Value |
| --- | --- |
| App | Next.js 16.4.6 store with `next start`, NoSkrap 0.7.0 with #32 |
| Scraper | WebSkrap 4.2.0, Google Chrome 158, Chrome for Testing 158 |
| Host | 4 vCPU ARM64, 23 GiB RAM, Linux, `http://localhost` |
| Storage | `MemoryBotStorage` shared by the proxy and route handlers in one process |

The same build ran as three profiles:

- **off**: no NoSkrap; the proxy only records requests.
- **core**: enforce mode with every built-in mechanism.
  - Protected routes `/products`, `/api/search`, `/login`.
  - Header signals and extended `automationUserAgents`.
  - Cookie continuity, IP and visitor rate limits, cookie churn.
  - Signed interaction telemetry and `maxPageViewsWithoutInteraction: 5`.
  - `behavior.repeatedObserve` and `behavior.noTelemetry` with default scores.
  - Verified crawlers, a challenge pass with default pass limits, fail-closed storage.
- **full**: `core` plus custom `signals` from a browser fingerprint posted with the telemetry token:
  - headless brand, +40;
  - webdriver, +40;
  - User-Agent versus Client Hints mismatch, +25;
  - zero window size, +20;
  - missing fingerprint, +20;
  - software WebGL renderer, +10.

The challenge page is a local 16-bit proof-of-work with a press-and-hold button, verified by `createNoSkrapChallengePassHandler`. Each run starts from a fresh NoSkrap state.

## Metrics

| Metric | Definition |
| --- | --- |
| Scraped | Items whose content check passed, divided by items attempted |
| Flagged | Requests with a score of 30 or more |
| Enforced | Requests answered with a challenge redirect, 403 or 503 |
| False positive | A human-baseline request that was flagged or enforced |

Request rates count every request the proxy scored, including Next.js link prefetches. The benchmark app reads the client IP from the first `x-forwarded-for` value. For clients that do not send the header, Next.js fills in the socket address.

## Results

Unprotected, every scenario scraped 100% of items.

| Client | Scraped, core | Enforced, core | Scraped, full | Enforced, full |
| --- | --- | --- | --- | --- |
| WebSkrap headless batch | 18% | 78% | 18% | 85% |
| WebSkrap fresh session per page | 67% | 47% | 67% | 72% |
| WebSkrap masked headless UA | 80% | 6% | 40% | 25% |
| WebSkrap virtual display | 80% | 9% | 40% | 51% |
| WebSkrap Chrome for Testing | 20% | 76% | 11% | 89% |
| WebSkrap mobile profile, full mode | 80% | 6% | 40% | 27% |
| WebSkrap Edge profile, locale mode | 22% | 77% | 33% | 71% |
| WebSkrap stealth settings | 80% | 10% | 67% | 23% |
| WebSkrap documents only, no JavaScript | 40% | 60% | 40% | 60% |
| WebSkrap text-only | 33% | 67% | 27% | 73% |
| WebSkrap stealth with solvers | 80% | 9% | 53% | 30% |
| WebSkrap headless with solvers | 22% | 78% | 24% | 80% |
| WebSkrap passing the challenge | 80% | 19% | 11% | 93% |
| WebSkrap burst of 40 pages | 8% | 89% | 4% | 96% |
| WebSkrap interactive, virtual display | 71% | 43% | 71% | 40% |
| WebSkrap interactive, headless | 12% | 76% | 6% | 97% |
| WebSkrap CLI | 40% | 74% | 40% | 94% |
| curl | 100% | 0% | 100% | 0% |
| Python urllib with cookies | 100% | 0% | 100% | 0% |
| Spoofed Chrome headers | 75% | 25% | 38% | 62% |
| Burst with cookie churn | 89% | 11% | 89% | 11% |
| Burst with spoofed `X-Forwarded-For` | 100% | 0% | 100% | 0% |
| Human, normal pace | 100% | 0% | 100% | 0% |
| Human, fast pace | 100% | 0% | 100% | 0% |

The human baseline is a real Google Chrome with no DevTools protocol and no automation flags. X11 XTEST mouse and keyboard input drives it at human pace, and every search and login it made succeeded.

### Overhead

200 sequential page requests per profile:

| Profile | Page p50 | Page p95 | Proxy scoring p50 |
| --- | --- | --- | --- |
| off | 14.91 ms | 39.69 ms | 0.04 ms |
| core | 16.64 ms | 31.57 ms | 1.43 ms |
| full | 14.63 ms | 31.12 ms | 1.44 ms |

The 0.7.0 run measured 1.11 ms (core) and 1.31 ms (full) proxy scoring p50 on the same host. `behavior.repeatedObserve` adds a storage call only to requests that already score at `observe` or higher.

## Changes since 0.7.0

Built-in rules (`core`), 0.7.0 run → this run:

| Client | Scraped | Enforced |
| --- | --- | --- |
| WebSkrap headless batch | 47% → 18% | 16% → 78% |
| WebSkrap fresh session per page | 100% → 67% | 0% → 47% |
| WebSkrap masked headless UA | 100% → 80% | 0% → 6% |
| WebSkrap virtual display | 100% → 80% | 0% → 9% |
| WebSkrap Chrome for Testing | 47% → 20% | 17% → 76% |
| WebSkrap mobile profile, full mode | 100% → 80% | 0% → 6% |
| WebSkrap Edge profile, locale mode | 47% → 22% | 16% → 77% |
| WebSkrap stealth settings | 100% → 80% | 0% → 10% |
| WebSkrap documents only, no JavaScript | 47% → 40% | 53% → 60% |
| WebSkrap text-only | 47% → 33% | 36% → 67% |
| WebSkrap stealth with solvers | 100% → 80% | 0% → 9% |
| WebSkrap headless with solvers | 47% → 22% | 15% → 78% |
| WebSkrap passing the challenge | 100% → 80% | 1% → 19% |
| WebSkrap burst of 40 pages | 15% → 8% | 40% → 89% |
| WebSkrap interactive, virtual display | 100% → 71% | 0% → 43% |
| WebSkrap interactive, headless | 83% → 12% | 33% → 76% |
| WebSkrap CLI | 100% → 40% | 0% → 74% |
| curl | 100% → 100% | 0% → 0% |
| Python urllib with cookies | 100% → 100% | 0% → 0% |
| Spoofed Chrome headers | 100% → 75% | 0% → 25% |
| Burst with cookie churn | 100% → 89% | 0% → 11% |
| Burst with spoofed `X-Forwarded-For` | 100% → 100% | 0% → 0% |
| Human, normal pace | 100% → 100% | 0% → 0% |
| Human, fast pace | 100% → 100% | 0% → 0% |

Four changes produced these results:

- `behavior.repeatedObserve` adds 30 points after more than 5 `observe` decisions per visitor, or 20 per trusted IP, in 10 minutes.
- `behavior.noTelemetry` adds 20 points to visitors that make protected page views and never send telemetry.
- Link prefetches use their own rate counters with four times the limits.
- The challenge-pass handler allows 10 passes per visitor and 60 per trusted IP per hour.

The client that passes the challenge needed one pass per run, so the pass limits did not apply to it. Escalation alone raised its enforced rate. With fingerprint signals (`full`), three headless scenarios scraped more than with 0.7.0: Edge profile 13% → 33%, text-only 7% → 27% and headless with solvers 11% → 24%.

## What gets through

- **A browser that hides the headless User-Agent gets most pages of a short crawl.** WebSkrap drives real Chrome, so Fetch Metadata, Client Hints and `Accept-Language` are genuine. Escalation starts only after several suspicious page views.
- **Trusted input from automation counts as interaction.** Input dispatched through the DevTools protocol has `isTrusted` set, so the telemetry beacon records it. The telemetry token proves that the page was rendered, not that a person used it.
- **One challenge pass is enough for a short crawl.** A short script that holds the button through the DevTools protocol passes in about 3 seconds. Scores below the block threshold are then allowed for 10 minutes. The pass limits stop only clients that need many passes.
- **Short cookie-less crawls stay below the IP limit.** curl and urllib sent 15 requests per run, fewer than the 20 `observe` decisions that the trusted-IP limit needs.
- **`getClientIp` must not trust client headers.** Next.js sets `x-forwarded-for` only when the client did not send one. A scraper that rotated the header evaded every IP-based rule. Read a value that your own proxy or platform sets. See [Next Proxy](/docs/user-guide/next-proxy#client-ip).

## Limitations

- One host, one IP, and plain HTTP on `localhost`, which NoSkrap treats as a trustworthy origin.
- The human baseline is input automation in a real browser, not real users.
- Turnstile and Microsoft Edge were not benchmarked.
- The fingerprint signals in `full` are custom code in the demo app, not part of NoSkrap.

## Reproduce

Build NoSkrap and the demo app, then run the benchmark from the repository root:

```bash
bun run build
cd bench/app && bun install && bun run build && cd ../..
PYTHONPATH=~/projects/webskrap/src python bench/runner/run.py --reps 3 --seed 7
```

The runner needs WebSkrap's source tree, Google Chrome, Xvfb and `uv`. `bench/README.md` lists every option.
