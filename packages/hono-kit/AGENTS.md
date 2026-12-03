# @cf-ai-spa/hono-kit — AGENTS.md

Hono building blocks for a JSON API on Workers. Private workspace package (TypeScript source, no build step). It never imports an app's `Env`: bindings and keys are passed in by the app (root `AGENTS.md`, "Package boundary").

| Export | Purpose |
|---|---|
| `validate(target, schema)` | `@hono/zod-validator` with a `400 { error: { formErrors, fieldErrors } }` body. Read input with `c.req.valid(target)`; types flow into the RPC client |
| `rateLimit({ limiter, key })` | Cloudflare `RateLimit` binding as middleware: 429 with `Retry-After: 60`; no key (`null`) skips limiting |
| `byClientIp`, `byUserId` | Key functions. `byUserId` must run after the middleware that sets `c.var.user` |
| `apiSecurity({ maxBodyBytes })` | `secureHeaders()` + `csrf()` + `bodyLimit` with a JSON 413. Returns an array: spread it into `app.use` |
| `jsonErrors(app)` | JSON `notFound` (404) and `onError` (`HTTPException` status/message, otherwise a logged 500) |

## Wiring (see `apps/api/src/index.ts`)

```ts
const app = new Hono<Env>();
app.use("/api/*", ...apiSecurity({ maxBodyBytes: MAX_BODY_BYTES }));
app.use("/api/ai/*", authMiddleware, rateLimit<Env>({ limiter: (c) => c.env.AI_RATE_LIMITER, key: byUserId }));
jsonErrors(app);
```

Pass the app's `Env` as the type argument of `rateLimit<Env>` so `c.env` is typed; the binding name lives only in the app. Tests use plain Vitest and `app.request()` with a fake `RateLimiter` (no Workers runtime).
