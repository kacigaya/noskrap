# Benchmark

We scraped a NoSkrap-protected Next.js 16 store with every WebSkrap mode, plain HTTP clients and a human-driven Chrome, and recorded what NoSkrap stopped, what it missed, and what it cost.

The benchmark and the demo app live in the repository's `bench/` directory. Every number on this page comes from its `results/summary.json`, from a run on 2026-12-10: 216 scenario runs, 3 repetitions each, seed 7.

## Results at a glance

- **Built-in rules catch scrapers that reveal themselves in the User-Agent.** Default headless Chrome sends `HeadlessChrome`, and NoSkrap held it to 47% of the target items.
- **Hiding the headless User-Agent defeats the built-in rules.** WebSkrap modes that remove it (masked UA, virtual display, stealth settings, mobile profile, interactive session) scraped 100%.
- **Low scores never add up to a challenge.** curl, urllib, spoofed Chrome headers and cookie churn scored 15 to 55 on every request: flagged, never challenged.
- **Custom fingerprint signals cut headless scraping to 0–18%.** They used the `signals` option. Modes without headless markers still scraped 100%.
- **No human requests were blocked: 0 of 1,439.** Two fast-pace human requests were flagged `observe` by `rate.routeBurst` from Next.js link prefetches.
- **Proxy scoring cost 1.1 ms per request (p50), or 1.3 ms with custom signals.**

## Setup

| Item | Value |
| --- | --- |
| App | Next.js 16.4.6 store with `next start`, NoSkrap 0.7.0 |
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
  - Verified crawlers, a challenge pass, fail-closed storage.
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

Request rates count every request the proxy scored, including Next.js link prefetches.

## Results

Unprotected, every scenario scraped 100% of items.

| Client | Scraped, core | Enforced, core | Scraped, full | Enforced, full |
| --- | --- | --- | --- | --- |
| WebSkrap headless batch | 47% | 16% | 18% | 87% |
| WebSkrap fresh session per page | 100% | 0% | 100% | 54% |
| WebSkrap masked headless UA | 100% | 0% | 100% | 0% |
| WebSkrap virtual display | 100% | 0% | 100% | 0% |
| WebSkrap Chrome for Testing | 47% | 17% | 11% | 89% |
| WebSkrap mobile profile, full mode | 100% | 0% | 100% | 0% |
| WebSkrap Edge profile, locale mode | 47% | 16% | 13% | 93% |
| WebSkrap stealth settings | 100% | 0% | 100% | 0% |
| WebSkrap documents only, no JavaScript | 47% | 53% | 47% | 53% |
| WebSkrap text-only | 47% | 36% | 7% | 94% |
| WebSkrap stealth with solvers | 100% | 0% | 100% | 0% |
| WebSkrap headless with solvers | 47% | 15% | 11% | 95% |
| WebSkrap passing the challenge | 100% | 1% | 58% | 39% |
| WebSkrap burst of 40 pages | 15% | 40% | 3% | 98% |
| WebSkrap interactive, virtual display | 100% | 0% | 100% | 0% |
| WebSkrap interactive, headless | 83% | 33% | 0% | 99% |
| WebSkrap CLI | 100% | 0% | 100% | 86% |
| curl | 100% | 0% | 100% | 0% |
| Python urllib with cookies | 100% | 0% | 100% | 0% |
| Spoofed Chrome headers | 100% | 0% | 100% | 0% |
| Burst with cookie churn | 100% | 0% | 100% | 0% |
| Burst with spoofed `X-Forwarded-For` | 100% | 0% | 100% | 0% |
| Human, normal pace | 100% | 0% | 100% | 0% |
| Human, fast pace | 100% | 0% | 100% | 0% |

The human baseline is a real Google Chrome with no DevTools protocol and no automation flags. X11 XTEST mouse and keyboard input drives it at human pace, and every search and login it made succeeded.

### Overhead

200 sequential page requests per profile:

| Profile | Page p50 | Page p95 | Proxy scoring p50 |
| --- | --- | --- | --- |
| off | 8.95 ms | 12.07 ms | 0.03 ms |
| core | 11.58 ms | 16.20 ms | 1.11 ms |
| full | 11.49 ms | 15.55 ms | 1.31 ms |

## What gets through

- **A browser that hides the headless User-Agent passes as a real one.** WebSkrap drives real Chrome, so Fetch Metadata, Client Hints and `Accept-Language` are genuine. Headless Chrome 158 also names "Google Chrome" in `sec-ch-ua`, so `headers.unbrandedChromium` fires only for Chrome for Testing.
- **Scores do not accumulate across requests.** A visitor scoring 30 to 55 on every request stays at `observe` however many pages it loads. `behavior.noPageInteraction` alone adds 30 and reaches only `observe`.
- **Trusted input from automation counts as interaction.** Input dispatched through the DevTools protocol has `isTrusted` set, so the telemetry beacon records it. The telemetry token proves that the page was rendered, not that a person used it.
- **Challenge passes are unlimited.** WebSkrap's built-in solvers do not recognize a custom challenge page. A short script that holds the button through the DevTools protocol passes in about 3 seconds, then scores below the block threshold are allowed for 10 minutes. The block threshold still applies after a pass.
- **`getClientIp` must not trust client headers.** Next.js sets `x-forwarded-for` only when the client did not send one. A scraper that rotates the header evaded every IP-based rule in the benchmark. Read a header your own proxy or platform overwrites. See [Next Proxy](/docs/user-guide/next-proxy).
- **Link prefetches count toward rate limits.** One human page view produced about 7 prefetch requests, which caused the only human flags.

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
