# Tasks

## 1. Spike and boundary enforcement

- [x] 1.1 Spike the sub-app typing (design decision 2): in a scratch branch, mount a `Hono` sub-app typed with a narrower env (`Variables: { user: { id: string } }`) into `Hono<Env>` via `.route()`. Verify that `pnpm typecheck` passes with no casts and that `InferResponseType<typeof api.ai.chat.$post>` in `apps/web` still resolves to the route's response type. If it fails, record the generic-factory fallback in design.md before continuing.
- [x] 1.2 Add the package boundary check (design decision 5): a Biome `overrides` entry for `packages/**` with `noRestrictedImports` forbidding `@cf-ai-spa/api`, plus a check script (`scripts/check-package-boundaries.ts`, outside `scripts/ci` because that directory is removed from new projects) run by `pnpm lint` that rejects `apps/*` dependencies in `packages/*/package.json` and relative imports into `apps/`. Verify that a temporary `import "../../../apps/api/src/env.js"` in a package makes `pnpm lint` fail and name the file, and that removing it makes `pnpm lint` pass.
- [x] 1.3 Document the boundary rule: add "packages never import app `Env`, binding names or feature ids; apps are compositions" to root `AGENTS.md` (Architecture and Conventions). Verify by reading the rendered section.

## 2. `@cf-ai-spa/hono-kit`

- [x] 2.1 Scaffold `packages/hono-kit` (private, `type: module`, source `exports`, `tsconfig` extending `@cf-ai-spa/tsconfig/worker`, `typecheck` and `test` scripts, plain Vitest). Verify that `pnpm install` and `pnpm --filter @cf-ai-spa/hono-kit typecheck` succeed.
- [x] 2.2 Move `validate()` from `apps/api/src/lib/validate.ts` into the package with a test for the `{ error: { formErrors, fieldErrors } }` 400 body. Verify that `pnpm --filter @cf-ai-spa/hono-kit test` passes.
- [x] 2.3 Implement `rateLimit({ limiter, key })`, `byClientIp` and `byUserId` with tests (skip when the key is null, 429 with `Retry-After: 60`, pass-through on success) using a fake `RateLimit`. Verify that the package tests pass.
- [x] 2.4 Implement `apiSecurity({ maxBodyBytes })` and `jsonErrors(app)` from the current `index.ts` block, with tests for the JSON 413, 404, `HTTPException` and 500 bodies. Verify that the package tests pass.
- [x] 2.5 Rewire `apps/api` to use the package: delete `lib/validate.ts` and `middleware/rate-limit.ts`, update imports in routes and `index.ts`, and add the dependency. Verify that `pnpm --filter @cf-ai-spa/api test` (including `rate-limit.test.ts` and `hardening.test.ts`) and `pnpm typecheck` pass unchanged.
- [x] 2.6 Write `packages/hono-kit/AGENTS.md` with a wiring example and update the `apps/api/AGENTS.md` Routes section to reference `validate` from the package. Verify that the example matches the code in `apps/api/src/index.ts`.

## 3. `@cf-ai-spa/auth`

- [x] 3.1 Scaffold `packages/auth` with `better-auth` pinned at the app's version and `@cloudflare/vitest-plugin` tests using an inline miniflare D1 database loaded from `apps/api/migrations` in the test config only. Verify that a trivial test runs with `pnpm --filter @cf-ai-spa/auth test`.
- [x] 3.2 Implement `createAuth(options)` (database, secret, baseURL with allowed hosts, `signUpAllowed`, optional `email` callbacks, `socialProviders`, limiter disabled, `cf-connecting-ip`) and `parseList()`, and export `type Auth`. Add tests for sign-up allowed or forbidden by policy and for verification being required only when `email` is supplied. Verify that the package tests pass.
- [x] 3.3 Implement `sessionMiddleware()` (401 JSON when there is no session, sets `c.var.user`) with a test. Verify that the package tests pass.
- [x] 3.4 Reduce `apps/api/src/lib/auth.ts` to wiring: read env vars, build email callbacks with `waitUntil` + `lib/email.ts` and social credentials, and keep every `@feature:email` and `@feature:social-login` marker in this file. Replace `middleware/auth.ts` with the package middleware. Verify that `auth.test.ts`, `auth-policy.test.ts` and `social-login.test.ts` pass unchanged and that `pnpm typecheck` passes.
- [x] 3.5 Re-point any `scripts/customize/features.json` `removeLines`/`replacements` pattern affected by 3.4. Verify that the customize manifest tests pass and that `scripts/ci/scaffold-check.sh` passes for the `email` and `social-login` removal cells, with no file under `packages/auth` edited by the removal.
- [x] 3.6 Write `packages/auth/AGENTS.md` (options, wiring example, how to add a Better Auth plugin and its migration) and update the Authentication wiring section of `apps/api/AGENTS.md`. Verify that the documented wiring matches `apps/api/src/lib/auth.ts`.

## 4. `@cf-ai-spa/ai-chat`

- [x] 4.1 Scaffold `packages/ai-chat` depending on `@tanstack/ai` at the pinned 0.65 range (no `@cloudflare/tanstack-ai`), with plain Vitest. Verify that `pnpm install` succeeds and that `pnpm peers check` shows no new warnings beyond the known 0.65 one.
- [x] 4.2 Move `fitToBudget()` and `persistAssistantReply()` into the package and define the `ChatTurn`, `ChatRequest` and `HistoryStore` types. Add tests for window trimming (the newest message is always kept) and for the reply being saved once after the stream completes. Verify that the package tests pass.
- [x] 4.3 Implement `createChatRoutes({ requestSchema, systemPrompt, adapter, budget, history? })` reproducing the current `/chat` behavior: an unpersisted path, and a persisted path where stored history is authoritative and only the new user turn is used. Test it with mocked `chat()` and an in-memory `HistoryStore`. Verify that the package tests pass.
- [x] 4.4 Rewire `apps/api/src/routes/ai.ts` to construct the Workers AI gateway adapter and the Conversation-backed `HistoryStore`, keep `CHAT_SYSTEM_PROMPT`, and mount `createChatRoutes(...)` at `/api/ai`. Delete `lib/chat-context.ts`. Verify that `ai.test.ts` and `conversation.test.ts` pass unchanged and that `apps/web` typechecks against the chat route.
- [x] 4.5 Update `apps/api/src/__tests__/setup/mock-ai.ts` only if the mocked module graph changed (the `@tanstack/ai` mock must still reach the package). Verify that `ai.test.ts` passes with no real AI binding calls.
- [x] 4.6 Write `packages/ai-chat/AGENTS.md` (wiring with a non-Workers-AI adapter, implementing `HistoryStore`) and update the root `AGENTS.md` AI Integration section (the `fitToBudget` location and the system prompt still owned by the app). Verify that the paths referenced in docs exist.

## 5. Workspace spec, docs and integration checks

- [x] 5.1 Update the README package table and the `monorepo-workspace` references in docs to list the new packages. Verify that `rg 'five packages'` returns no stale claims.
- [x] 5.2 Confirm that the rename covers the new packages: in a scaffolded copy from `scripts/ci/scaffold-check.sh` (the customize guard refuses to run in the template checkout), verify that `rg 'cf-ai-spa' packages/` finds nothing and that the new packages resolve under the new scope.
- [x] 5.3 Run the full scaffold matrix locally (`scripts/ci/scaffold-check.sh` for all six cells). Verify that every cell passes typecheck, tests, build and dry-run deploy.
- [x] 5.4 Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` from the root. Verify that all pass, that `apps/api` test files changed only in import paths (`git diff --stat apps/api/src/__tests__`), and that `openspec validate extract-reusable-packages --strict` passes.

## Workflow follow-up

- Start implementation only after `create-starter-cli` and `production-readiness` are archived.
- Follow-up changes: web packages (chat view, auth forms), the Conversation / sandbox / agent-task packages with injectable Workflow steps, and a shared test-utilities package.
- Archive this change after review, then confirm that `openspec/specs/monorepo-workspace/spec.md` contains the new requirements.
