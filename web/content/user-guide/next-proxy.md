# Next Proxy

`createNoSkrapProxy` wraps Next.js proxy middleware and applies the core scorer to matching requests.

```ts
import { createNoSkrapProxy } from "noskrap/next";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

export const proxy = createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  protectedRoutes: ["/api/search", "/login", "/checkout"],
});
```

The example uses Next.js 16's `proxy.ts`. For Next.js 15, create
`middleware.ts` instead and export `middleware`:

```ts
import { createNoSkrapProxy } from "noskrap/next";

export const middleware = createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  protectedRoutes: ["/api/search", "/login", "/checkout"],
});
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
```

Use a shared production storage implementation in every entrypoint. The memory
fallback is for tests and development; Next.js proxy and route bundles can
have separate stores even on a single server. See the API reference for Redis
configuration and Edge-compatible adapters.

## Observe mode

Observe mode is the default. It scores traffic, returns `NextResponse.next()`, and sets the signed visitor cookie.

```ts
createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  protectedRoutes: ["/api/search"],
  onDecision: (result) => console.info("noskrap", result),
});
```

The callback is the observation path; NoSkrap does not expose risk details to
the client.

## Enforce mode

In enforce mode:

- `block` returns `403`.
- `challenge` redirects browser navigation to `challengePath` when configured:
  307 for GET/HEAD, 303 for other methods. API/fetch requests receive 403 JSON
  with `challengeUrl`. Without a challenge path, the
  request continues like `observe`; the decision still reaches `onDecision`.
- `allow` and `observe` continue.

Every response, including the `403` and the redirect, carries the signed
visitor cookie so continuity survives enforcement.

```ts
createNoSkrapProxy({
  secret: process.env.NOSKRAP_SECRET!,
  mode: "enforce",
  protectedRoutes: ["/api/search"],
  challengePath: "/bot-check",
  recoveryRoutes: ["/api/noskrap/telemetry", "/api/noskrap/challenge-pass"],
});
```

## Protected routes

A protected route matches the exact path or any child path.

```ts
protectedRoutes: ["/api/search"]
```

This protects `/api/search` and `/api/search/suggestions`. Trailing slashes are
ignored; `/` protects every path, while `/api/searching` stays separate.
Children share the longest matching protected prefix for rate counters.

## Client IP

IP rate limiting is disabled unless you supply a trusted resolver. Every
IP-based rule (`rate.routeBurst`, `behavior.cookieChurn`,
`behavior.repeatedObserve` and the challenge-pass IP limit) uses it.

Do not read the first `x-forwarded-for` value. Next.js sets the header only
when the client did not send one:

```js
// next/dist/server/base-server.js
req.headers['x-forwarded-for'] ??= originalRequest?.socket?.remoteAddress
```

With `next start` and no proxy in front, a client can send any
`x-forwarded-for` value and gets a fresh IP bucket for every request. Read a
value that your own infrastructure sets.

Behind Cloudflare, with the origin reachable only through Cloudflare:

```ts
getClientIp: (request) => request.headers.get("cf-connecting-ip")
```

Behind one reverse proxy that appends the peer address to `x-forwarded-for`,
such as nginx with `$proxy_add_x_forwarded_for`, read the last hop. Values
before it come from the client:

```ts
getClientIp: (request) =>
  request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || null
```

With more trusted proxies in the chain, skip one more value from the end for
each of them. On Vercel, `x-forwarded-for` is overwritten by the platform and
`x-real-ip` holds the client address. Block direct access to the origin in
every case, or a client can bypass the proxy and set the header itself.

## Recovery and outages

`recoveryRoutes` bypasses scoring and enforcement for exact paths only. Include
telemetry and challenge-pass endpoints so a challenged visitor can recover.
Their handlers must still verify proof and apply application-level abuse limits;
children of a recovery path remain protected. The challenge page avoids redirect
loops but still blocks high-risk requests unless explicitly listed for recovery.

Storage errors/timeouts default to passing requests in observe mode and 503 in
enforce mode. Configure `storageFailureMode` and `storageTimeoutMs` explicitly
when your service needs another policy; monitor `scoringAvailable` in
`onDecision`. A slow observation callback is awaited, so keep it bounded.

## Server Components

Use the page helper when the proxy matches the page:

```tsx
import { getNoSkrapPageDecision } from "noskrap/next";
import { noSkrapConfig } from "@/lib/noskrap";

export default async function ProductsPage() {
  const result = await getNoSkrapPageDecision("/products", noSkrapConfig);
  return <p>Decision: {result.decision}</p>;
}
```

Pass the page's absolute pathname without a query or fragment. The helper reads
`next/headers` and verifies the signed proxy context, page path, host, visitor
cookie, method, and expiry. The decision already includes the query that the
proxy scored. The helper does not rebuild a `Request` or run scoring again.

Missing or mismatched context throws. Ensure the proxy matcher includes the
page and use the same configuration in both places. Call the helper during
request rendering, outside cached functions. Server Components cannot set the
returned cookies; the proxy already sends them. Do not render scores or reasons
in a public production page unless your application needs them.
