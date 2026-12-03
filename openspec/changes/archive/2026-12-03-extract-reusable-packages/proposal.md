# Proposal

## Why

Almost all the reusable server code in `apps/api` imports the app-wide `Env` type, which declares every binding name, variable and feature in the template. The validator, rate limiter, error handling, Better Auth setup, and chat streaming and history trimming are all coupled to it. None of it can be reused, tested on its own, or extended without editing the app. A forker adding a feature ends up editing the same few files (`env.ts`, `index.ts`, `lib/auth.ts`). The template should instead show the apps as example compositions of independent building blocks.

## What Changes

- Add three workspace-internal packages extracted from `apps/api`. They are private, export TypeScript source, have no build step, and are renamed by `pnpm customize` like the existing `@cf-ai-spa/*` packages:
  - `@cf-ai-spa/hono-kit`: the zod request validator, the rate-limit middleware (with binding and key supplied by the caller), and the JSON `notFound`/`onError` handlers and `/api/*` security stack.
  - `@cf-ai-spa/auth`: a Better Auth factory and session middleware. Email sending, social provider credentials and the sign-up policy are injected as options instead of read from named bindings.
  - `@cf-ai-spa/ai-chat`: a chat route factory over TanStack AI. It takes the system prompt, model allowlist, context budget, gateway options and an optional history store. It also provides the context-window trimming and stream-persistence helpers.
- Establish a package boundary rule: a package declares the minimal bindings it needs as its own structural type. It never imports an app's `Env`, binding names or feature flags. Packages compose with the app's `Env`, and their routes are mounted with Hono `.route()` so `AppType` inference is unchanged.
- `apps/api` becomes the reference composition. It keeps `env.ts`, the server-owned prompts and policies, the Durable Object and Workflow classes (with their names unchanged), the Email Service adapter and social-credential reading, and wires the packages in `index.ts`.
- Update `scripts/customize/features.json` patterns and paths for the moved code, so that every feature can still be removed and the scaffold CI matrix stays green.
- No HTTP behavior changes. The routes, status codes, response bodies, headers, rate limits and auth flows are the same, and the existing `apps/api` tests pass unchanged apart from import paths.
- **Assumption (scope):** web packages (chat view, auth forms), the Conversation, sandbox and agent-task packages, and a shared test-utilities package are left for follow-up changes. The Conversation Durable Object stays in the app and implements the history-store interface defined by `@cf-ai-spa/ai-chat`.

## Capabilities

### New Capabilities
<!-- None: the extracted code keeps its existing behavior, which is already specified by
     ai-integration, auth-middleware and (in-flight) rate-limiting. -->

### Modified Capabilities
- `monorepo-workspace`: The package structure requirement stops listing a fixed set of five packages. New requirements cover feature packages that never import app environment types, and apps as reference compositions of those packages.

## Impact

- **Code:** new `packages/hono-kit`, `packages/auth` and `packages/ai-chat` (source, package-local tests and a `tsconfig` for each). In `apps/api`: `lib/validate.ts`, `middleware/rate-limit.ts`, `middleware/auth.ts`, most of `lib/auth.ts`, `lib/chat-context.ts`, and the body of `routes/ai.ts` move into packages, and `index.ts` becomes wiring.
- **Template tooling:** `scripts/customize/features.json`. The `email` and `social-login` entries reference `lib/auth.ts` and `routes/auth-config.ts`, and both files stay in the app as wiring, so their markers stay too. Every pattern must still match, and the scaffold CI matrix must pass with each feature removed.
- **Dependencies:** `better-auth`, `@tanstack/ai`, `@cloudflare/tanstack-ai`, `@hono/zod-validator` and `hono` move or are added as package dependencies. Version pins (TanStack AI 0.65, Better Auth 1.7.29) are unchanged.
- **Docs:** root `AGENTS.md` architecture and conventions, `apps/api/AGENTS.md`, and the README package table.
- **Ordering:** start implementation after `create-starter-cli` and `production-readiness` are archived. Both edit the files being moved, and `create-starter-cli` owns the manifest that this change rewrites.
- **No impact on:** `wrangler.jsonc`, Durable Object migrations, D1 migrations, the SPA, or deployed behavior.
