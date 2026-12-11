# Benchmark

Humans got through every time. Headless scrapers got about a third of the pages, and stealth browsers got most of them.

We scraped a NoSkrap-protected Next.js store with every WebSkrap mode, plain HTTP clients and a real Chrome driven by a person's input. Each bar shows the share of pages that a group of clients got. The code lives in the repository's `bench/` directory.

This run used `protectedRoutes` in 0.8.0. It predates the separate
[browser and API policies](/docs/user-guide/next-proxy#protected-routes).

## What changed since 0.7.0

The run uses the escalation rules and challenge-pass limits from [#32](https://github.com/kacigaya/noskrap/pull/32). With built-in rules, compared with the 0.7.0 run from 2026-12-10:

- Headless Chrome scraped 18% of pages, down from 47%. `behavior.repeatedObserve` turns repeated `observe` decisions into challenges.
- The WebSkrap CLI scraped 40%, down from 100%. A fresh browser session per page scraped 67%, also down from 100%.
- Spoofed Chrome headers scraped 75%, down from 100%. `behavior.noTelemetry` marks clients that never run the telemetry beacon.
- Humans had no flagged requests, down from 2. Link prefetches now have their own rate counters.
- Scoring cost went from 1.1 ms to 1.4 ms per request (p50). The whole host was slower in this run: pages without NoSkrap also went from 9.0 ms to 14.9 ms.

## What still gets through

- **A browser that hides the headless User-Agent gets most pages of a short crawl.** WebSkrap drives real Chrome, so its headers are genuine. Escalation starts only after several suspicious page views, and a run asks for only 15 pages.
- **Automation input counts as interaction.** Input sent through the DevTools protocol is trusted by the browser, so the telemetry beacon records it.
- **One challenge pass is enough for a short crawl.** A script that holds the challenge button through the DevTools protocol passes in about 3 seconds. The pass then lasts 10 minutes. The pass limits stop only clients that need many passes.
- **Short crawls without cookies stay below the IP limit.** curl and urllib sent 15 requests per run, fewer than the 20 `observe` decisions that the IP limit needs.
- **`getClientIp` must not trust client headers.** Next.js keeps an `x-forwarded-for` header that the client sends. A scraper that changed the header on every request avoided every IP-based rule. See [Next Proxy](/docs/user-guide/next-proxy#client-ip).
- **Fingerprint signals did not always help more.** In three headless scenarios, the fingerprint profile scraped more than in 0.7.0. The Edge profile went from 13% to 33%.

## How we tested

| Item | Value |
| --- | --- |
| App | Next.js 16.4.6 store with `next start`, NoSkrap 0.8.0 |
| Scraper | WebSkrap 4.2.0, Google Chrome 158, Chrome for Testing 158 |
| Host | 4 vCPU ARM64, 23 GiB RAM, Linux, `http://localhost` |
| Storage | `MemoryBotStorage` shared by the proxy and route handlers in one process |
| Runs | 216 scenario runs, 3 repetitions each, seed 7, on 2026-12-11 |

The same build ran in three configurations:

- **Without NoSkrap**: the proxy only records requests.
- **Built-in rules**: enforce mode with every built-in rule at its default score, `maxPageViewsWithoutInteraction: 5`, protected routes `/products`, `/api/search` and `/login`, verified crawlers, a challenge pass with default pass limits, and fail-closed storage.
- **With fingerprint signals**: built-in rules plus custom `signals` from a browser fingerprint: headless brand (+40), webdriver (+40), User-Agent versus Client Hints mismatch (+25), zero window size (+20), missing fingerprint (+20) and software WebGL renderer (+10).

The challenge page is a local 16-bit proof-of-work with a press-and-hold button, verified by `createNoSkrapChallengePassHandler`. Each run starts from a fresh NoSkrap state. The human baseline is a real Google Chrome with no DevTools protocol, driven by X11 mouse and keyboard input at human pace. The benchmark app reads the client IP from the first `x-forwarded-for` value.

"Scraped" is the share of requested pages whose content check passed. "Enforced" is the share of requests that got a challenge or a block.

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
