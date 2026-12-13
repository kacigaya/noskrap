<p align="center">
  <img src="assets/logo.svg" alt="NoSkrap logo" width="140">
</p>

<h1 align="center">NoSkrap</h1>

<p align="center">
  <strong>Score bot risk in your Next.js app, and see why each score happened.</strong><br>
  <em>Request signals, signed visitor continuity, route velocity, interaction telemetry, and challenge passes.</em>
</p>

<p align="center">
  <a href="https://www.typescriptlang.org"><img alt="TypeScript 5.9" src="https://shieldcn.dev/badge/TypeScript-5.9-3178c6.svg?variant=secondary&amp;logo=typescript"></a>
  <a href="https://nextjs.org"><img alt="Next.js 15+" src="https://shieldcn.dev/badge/Next.js-15+-171717.svg?variant=secondary&amp;logo=nextdotjs"></a>
  <a href="https://bun.sh"><img alt="Bun 1.3" src="https://shieldcn.dev/badge/Bun-1.3-fbf0df.svg?variant=secondary&amp;logo=bun&amp;logoColor=171717"></a>
  <a href="https://github.com/kacigaya/noskrap/blob/main/LICENSE"><img alt="MIT License" src="https://shieldcn.dev/github/license/kacigaya/noskrap.svg?variant=secondary"></a>
</p>

## Install

```bash
bun add noskrap
```

## Quickstart

```ts
// proxy.ts
import { createNoSkrapProxy } from "noskrap/next";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};

export const proxy = createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  browserRoutes: ["/login", "/checkout"],
  apiRoutes: ["/api/search"],
});
```

The example uses Next.js 16's `proxy.ts`. For Next.js 15, create
`middleware.ts` instead and export `middleware`:

```ts
import { createNoSkrapProxy } from "noskrap/next";

export const middleware = createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  browserRoutes: ["/login", "/checkout"],
  apiRoutes: ["/api/search"],
});
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
```

On `browserRoutes`, a default curl request reaches the challenge threshold on
its first visit. Set `mode: "enforce"` and configure `challengePath` to serve
the challenge. On `apiRoutes`, clients can make requests without browser
headers or interaction telemetry. Existing `protectedRoutes` keep their scores.

Use a shared production storage implementation in every entrypoint. The memory
fallback is for tests and development; Next.js proxy and route bundles can
have separate stores even on a single server. See the API reference for Redis
configuration and Edge-compatible adapters.

Scores also escalate over time. `behavior.repeatedObserve` adds 30 points
after more than 5 `observe` decisions per visitor, or 20 per trusted IP, in 10
minutes. With `maxPageViewsWithoutInteraction`, `behavior.noTelemetry` adds
20 points for visitors that never sent telemetry. Next.js link prefetches use
separate rate counters with four times the limits. The challenge-pass handler
allows 10 passes per visitor and 60 per trusted IP per hour by default
(`challengePassLimits`). If you set `getClientIp`, read an address the client
cannot set: Next.js keeps a client-sent `x-forwarded-for`. See the
[API Reference](https://kacigaya.github.io/noskrap/docs/api-reference/).

## Documentation

- [Quickstart](https://kacigaya.github.io/noskrap/docs/getting-started/quickstart/)
- [Next Proxy](https://kacigaya.github.io/noskrap/docs/user-guide/next-proxy/)
- [Route Handlers](https://kacigaya.github.io/noskrap/docs/user-guide/route-handlers/)
- [Telemetry](https://kacigaya.github.io/noskrap/docs/user-guide/telemetry/)
- [Challenge Pass](https://kacigaya.github.io/noskrap/docs/user-guide/challenge-pass/)
- [API Reference](https://kacigaya.github.io/noskrap/docs/api-reference/)
- [Development](https://kacigaya.github.io/noskrap/docs/development/)
