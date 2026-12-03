# apps/api — AGENTS.md

API-specific conventions. Repo-wide rules (including all "never" rules) live in the root `AGENTS.md`.

## Durable Objects, Workflows, Containers

- `Conversation` DO (`src/durable-objects/conversation.ts`) — SQLite chat history, addressed by `conversationName(userId, conversationId)`
- `CodeSandbox` DO (`code-sandbox.ts`) — owns a Durable Object-managed container (`scheduling_policy: "durable_object"`, public beta) started from the Cloudflare-managed `cloudflare/debian-trixie` image via `this.ctx.container` (Sandbox SDK 1.0 model; the `@cloudflare/sandbox` package is not needed since `Files` isn't used)
- `AgentTaskWorkflow` (`src/workflows/agent-task.ts`) — generate → sandbox → save. Step results must be plain serializable objects (copy RPC results)
- All classes are exported from `src/index.ts`. DO RPC calls return promises — always `await` them
- **`storage.deleteAll()` in a SQLite DO drops its tables too** — delete rows with SQL instead (see `Conversation.clear()`)
- **workers-types v5**: the API uses `@cloudflare/workers-types@5` (needed for the DO container API and to satisfy wrangler's peer range)

## Routes

- Routes are chained (`new Hono<Env>().get(...).post(...)`) and validated with `validate(target, schema)` from `lib/validate.ts` (wraps `@hono/zod-validator`; 400 body is `{ error: z.flattenError(...) }`). Read input with `c.req.valid(target)`

## Authentication wiring

`createAuth(env)` in `src/lib/auth.ts` builds the Better Auth instance once per request (bindings are per-request) and stores it on the Hono context as `c.var.auth`. `/api/auth/*` is handled by `auth.handler`. `authMiddleware` calls `auth.api.getSession()` and sets `c.var.user`. Users and sessions are stored in D1; the schema is in `migrations/` (apply with `wrangler d1 migrations apply DB --local|--remote`). Social providers turn on only when both their client ID and secret are set.

## Testing

- `@cloudflare/vitest-plugin` for API tests (uses miniflare under the hood)
- Mock `@tanstack/ai` with `mockTanstackAi` and call the app through `appFetch` (see the header of `src/__tests__/setup/mock-ai.ts`). `vi.mock` only reaches modules re-imported after `vi.resetModules()`, never `SELF`; in files that reset modules, use `appFetch` for every request (mixing in `SELF` hangs or fails with cross-request I/O errors)
- Test bindings override `.dev.vars` via `miniflare.bindings` in `vitest.config.ts`
- D1 migrations are applied in `src/__tests__/setup/apply-migrations.ts`. Use `signUpAndGetCookie()` from `src/__tests__/setup/session.ts` for authenticated requests
- Workflow tests: mock steps with `introspectWorkflow(env.AGENT_TASK)` + `mockStepResult` (see `src/__tests__/agent.test.ts`)
