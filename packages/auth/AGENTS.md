# @cf-ai-spa/auth — AGENTS.md

Better Auth factory and session middleware for a Worker. Private workspace package (TypeScript source, no build step; `better-auth` is pinned at 1.7.29). It never imports an app's `Env`: the database, secrets, sign-up policy, email sender and social credentials are options (root `AGENTS.md`, "Package boundary"). It contains no `@feature` markers; the app owns them.

## Exports

| Export | Purpose |
|---|---|
| `createAuth(options)` | Better Auth instance, create it **per request** (bindings are per-request) |
| `type Auth` | `ReturnType<typeof createAuth>`, for `Variables.auth` in the app's `Env` |
| `sessionMiddleware` | 401 `{ error: "Unauthorized" }` without a session, else sets `c.var.user` (`{ id, email }`). Needs `c.var.auth` set first |
| `parseList(value)` | Comma-separated var → trimmed, non-empty strings |

`createAuth` options: `database` (the D1 binding), `secret`, `baseURL`, `allowedHosts?` (PR previews: per-request base URL limited to these hosts, wildcards OK, others fall back to `baseURL`), `signUpAllowed?(email)` (one hook for email/password and social sign-ups), `email?` (`sendResetPassword`, `sendVerificationEmail`; supplying it turns on verification and reset, omitting it leaves both off), `socialProviders?` (only the providers to enable). Better Auth's in-memory limiter is disabled (it is per isolate on Workers) and `cf-connecting-ip` is the client IP: rate-limit credential and email endpoints with `rateLimit` from `@cf-ai-spa/hono-kit`.

## Wiring (see `apps/api/src/lib/auth.ts` and `src/index.ts`)

```ts
export function createAuth(env: Bindings) {
  return createBetterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    allowedHosts: parseList(env.BETTER_AUTH_ALLOWED_HOSTS),
    signUpAllowed: (email) => isEmailAllowed(env, email),
    ...(emailEnabled && { email: { sendResetPassword, sendVerificationEmail } }),
    socialProviders: socialProviders(env),
  });
}
// index.ts
app.use("/api/*", async (c, next) => { c.set("auth", createAuth(c.env)); await next(); });
app.use("/api/ai/*", sessionMiddleware);
app.on(["GET", "POST"], "/api/auth/*", (c) => c.var.auth.handler(c.req.raw));
```

## Adding a Better Auth plugin

Add the plugin to `betterAuth({...})` in `src/create-auth.ts` (or expose an option for it), then generate the schema: `getMigrations(auth.options).compileMigrations()` and save the SQL as a **new** numbered file in `apps/api/migrations/` (never edit an applied migration). Tests apply `apps/api/migrations` through `vitest.config.ts` only (a test fixture, never imported by `src/`), so they run against the schema the app deploys.

## Testing

`@cloudflare/vitest-plugin` with an inline miniflare D1 database (`pnpm --filter @cf-ai-spa/auth test`). No wrangler config and no remote bindings.
