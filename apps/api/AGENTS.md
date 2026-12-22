# apps/api — AGENTS.md

API-specific conventions. Repo-wide rules (including all "never" rules) live in the root `AGENTS.md`.

## Durable Objects, Workflows, Containers

- `Conversation` DO (`src/durable-objects/conversation.ts`) — SQLite chat history, addressed by `conversationName(userId, conversationId)`
- `CodeSandbox` DO (`code-sandbox.ts`) — owns a Durable Object-managed container (`schedulingPolicy: "durable-object"` in `cloudflare.config.ts`, public beta) started from the Cloudflare-managed `cloudflare/debian-trixie` image via `this.ctx.container` (Sandbox SDK 1.0 model; the `@cloudflare/sandbox` package is not needed since `Files` isn't used)
- `AgentTaskWorkflow` (`src/workflows/agent-task.ts`) — generate → sandbox → save. Step results must be plain serializable objects (copy RPC results). Each step attempt emits its own wide event (`agent-task.generate | .execute | .append`, with `workflow.instanceId`, `step.name`, `step.outcome`) through `loggedStep()` (`src/lib/step-log.ts`); the generate event also carries the `ai.*` fields and never any prompt or code content
- All classes are exported from `src/index.ts`. DO RPC calls return promises — always `await` them
- **`storage.deleteAll()` in a SQLite DO drops its tables too** — delete rows with SQL instead (see `Conversation.clear()`)
- **workers-types v5**: the API uses `@cloudflare/workers-types@5` (needed for the DO container API and `ctx.exports`)

## Routes

- Routes are chained (`new Hono<Env>().get(...).post(...)`) and validated with `validate(target, schema)` from `@cf-ai-spa/hono-kit` (wraps `@hono/zod-validator`; 400 body is `{ error: z.flattenError(...) }`). Read input with `c.req.valid(target)`. Rate limits (`rateLimit<Env>({ limiter, key })`), the `/api/*` security stack and the JSON error handlers also come from the package; this app only names the bindings. See `packages/hono-kit/AGENTS.md`

## AI run telemetry

- Each chat run emits one `ai.chat` wide event, separate from the request event: the reply streams after the handler returns, so `routes/ai.ts` builds the run's own `createRequestLogger({ operation: "ai.chat", waitUntil })` and sets `_parentRequestId` to the request event's id (join on it). `createChatRoutes({ middleware })` hands it a `createAiTelemetry()` middleware (`src/lib/ai-telemetry.ts`)
- Fields live under `ai`: `model`, `provider`, `effort`, `usage.{input,output,total}` (absent, never zero, when the provider reports none), `finishReason`, `timing.{durationMs,firstTextMs,reasoningMs}`, `turns.{total,sent,trimmed}`, `outcome` (`completed | aborted | failed`), `abortReason`. A failure is logged with a structured `createError`
- **Privacy default**: no prompt, history or reply text. `AI_TELEMETRY_CONTENT` (`Stage.aiTelemetryContent`, `off` in both stages) set to `on` adds `ai.content.{input,output}`: only the new user turn and the reply, truncated to 2,000 characters, redacted. The system prompt and history are never captured, and the Workflow never captures content
- `evlog.ts` uses `initWorkersLogger` so these extra loggers emit through the same global config. Tests collect events with `initLogger({ silent: true, drain })` (see `ai.test.ts`); `mockTanstackAi` drives the middleware hooks (`chatBehavior.failWith` simulates a provider error)

## Authentication wiring

`createAuth(env)` in `src/lib/auth.ts` is wiring: it reads env vars and passes bindings, the sign-up policy (`isEmailAllowed`), the email callbacks (`waitUntil` + `lib/email.ts`) and the social credentials to the Better Auth factory in `@cf-ai-spa/auth`, and keeps the `@feature:email` / `@feature:social-login` markers. The instance is built once per request (bindings are per-request) and stored on the Hono context as `c.var.auth`. `/api/auth/*` is handled by `auth.handler`. `sessionMiddleware` (imported as `authMiddleware` in `src/index.ts`) calls `auth.api.getSession()` and sets `c.var.user`. Users and sessions are stored in D1; the schema is in `migrations/` (apply with `pnpm local:setup` locally, or `cf d1 migrations apply <DATABASE_ID>` from `apps/api` for the remote database). Social providers turn on only when both their client ID and secret are set. Options, plugins and migrations: `packages/auth/AGENTS.md`.

## Testing

- `@cloudflare/vitest-plugin` for API tests (uses miniflare under the hood)
- Mock `@tanstack/ai` with `mockTanstackAi` and call the app through `appFetch` (see the header of `src/__tests__/setup/mock-ai.ts`). `vi.mock` only reaches modules re-imported after `vi.resetModules()`, never `SELF`; in files that reset modules, use `appFetch` for every request (mixing in `SELF` hangs or fails with cross-request I/O errors)
- `vitest.config.ts` loads the Worker from `cloudflare.config.ts` (`config` option). Test bindings override `.dev.vars` via `miniflare.bindings`
- Durable Objects come from `exports` (`import { exports } from "cloudflare:workers"`), as in the app code
- D1 migrations are applied in `src/__tests__/setup/apply-migrations.ts`. Use `signUpAndGetCookie()` from `src/__tests__/setup/session.ts` for authenticated requests
- Workflow tests: mock steps with `introspectWorkflow(env.AGENT_TASK)` + `mockStepResult` (see `src/__tests__/agent.test.ts`)

<!-- evlog:start -->
## Logging with evlog

This project uses [evlog](https://evlog.dev). Follow these rules when you add or change logging.

**One wide event per operation.** A request, a job, or a user action produces one event carrying
everything about it, not one log line per step.

- Get the request logger with `c.get('log')` or `useLogger()` from `evlog/hono` inside a route handler.
- Add context as you learn it: `log.set({ user: { id, plan }, cart: { items, total } })`.
- Group related fields into objects. Never flat abbreviations like `{ uid, n, t }`.
- Never pass a raw body (`log.set({ user: body })` leaks passwords). List fields explicitly.
- Total request duration is computed at emit; time individual upstream or model hops by hand when you need per-hop numbers.
- For deferred or `waitUntil` work tied to a request, use `log.fork('label', fn)` when your integration provides it instead of mutating the request logger after the response. On Cloudflare Workers, create a separate `createRequestLogger({ operation, waitUntil: ctx.waitUntil.bind(ctx) })`, set `_parentRequestId`, record errors with `log.error(error)` and call `log.emit()` in `finally`, and register the work with `ctx.waitUntil()`. That logger emits through the global drain, so configure the drain with `initWorkersLogger({ drain })`: a drain passed only to `withEvlog(handler, { drain })` never sees it.
- `log.debug()` is for step detail and is stripped from production builds.
- In tests, silence console output with `initLogger({ silent: true })`, not `enabled: false`, when you still want events to drain or reach `useLogger()`.

**Errors are structured, never bare.**

```ts
throw createError({
  message: 'Payment failed',
  status: 402,
  why: 'Card declined by the issuer',
  fix: 'Use a different payment method',
  internal: { correlationId },   // drains only, never reaches the client
})
```

Never `throw new Error(...)`. Never `console.error(e); throw e`; use `log.error(e)`.
When the same error appears in three or more places, promote it to `defineErrorCatalog()`.

**Sensitive actions get an audit trail.** Call `log.audit({ action, actor, target, outcome })`
on anything that changes permissions, money, or personal data. Audit entries are never sampled.
Use database row IDs in `target.id`, never raw bearer or invite tokens (`id` is not a secret key name).

**Never log** passwords, tokens, API keys, full card numbers, raw URL secrets, or session JWTs.
Redaction is on in production (`NODE_ENV=production`), not in dev, and is a safety net, not a substitute for choosing fields yourself.

Check coverage with `pnpm evlog map --no-write` (or `npx evlog map --no-write`). Diagnose setup with `pnpm evlog doctor` (or `npx evlog doctor`).
Deeper guidance is in the `review-logging-patterns` skill. Read it before a logging change.
<!-- evlog:end -->
