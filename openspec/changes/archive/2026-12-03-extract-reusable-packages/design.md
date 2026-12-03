# Design

## Context

See proposal.md for the motivation. Current shape of the code that moves:

```
 apps/api/src/env.ts  (one Env: every binding, var, feature)
        ^        ^            ^               ^
        |        |            |               |
 lib/validate  middleware/   lib/auth.ts     routes/ai.ts + lib/chat-context.ts
               rate-limit    (Better Auth,   (gateway adapter, system prompt,
               middleware/   email via        fitToBudget, persistAssistantReply,
               auth          env.EMAIL,       Conversation DO stub by name)
                             social via
                             env.GITHUB_*)
```

Constraints that shape the approach:

- `AppType` (consumed by `apps/web` through `hono/client`) is inferred from the static `.route()` chain in `apps/api/src/index.ts`. A loop-based plugin registry would erase it.
- Durable Object and Workflow class names are referenced by `wrangler.jsonc` and by the append-only DO migrations. None of those classes move in this change.
- The existing packages export TypeScript source with no build step, and `pnpm customize` renames the `@cf-ai-spa` scope. New packages follow the same model, because the proposal fixes them as workspace-internal.
- The `email` and `social-login` features are removed with markers and `removeLines` patterns in `apps/api/src/lib/auth.ts` and `routes/auth-config.ts` (`scripts/customize/features.json`).
- TanStack AI is pinned at 0.65 and Better Auth at 1.7.29 (root `AGENTS.md`, Gotchas).

## Goals / Non-Goals

**Goals:**
- Each package compiles and tests without `apps/*` on the import graph.
- The app's `index.ts` reads as a composition: pick bindings, pick policy, mount routes.
- Zero HTTP-visible change. The current `apps/api` test suite is the regression net.

**Non-Goals:**
- Publishing to npm, semver, or build output (see proposal).
- Moving Durable Objects, the Workflow, the sandbox, web components or test helpers (follow-up changes).
- Changing `wrangler.jsonc`, migrations or bindings.

## Decisions

**1. Packages declare structural binding types and take bindings through accessors.**

Each package exports the minimal shape it needs, and its factories accept functions that pull bindings from the environment:

```ts
// @cf-ai-spa/hono-kit
rateLimit({ limiter: (c) => c.env.AI_RATE_LIMITER, key: byUserId })

// @cf-ai-spa/auth
createAuth({ database: env.DB, secret, baseURL, signUpAllowed, email?, socialProviders })

// @cf-ai-spa/ai-chat
createChatRoutes({ requestSchema, systemPrompt, adapter: (c, model) => ..., history?: (c, id) => store })
```

- The app is the only place that names `AI_RATE_LIMITER`, `EMAIL`, `CONVERSATION`, `GITHUB_CLIENT_ID` and similar bindings. The `rateLimit` binding-name union (`"AUTH_RATE_LIMITER" | "AI_RATE_LIMITER"`) goes away.
- Alternatives considered: (a) the package takes the whole `Env` as a generic parameter and reads fixed keys. That is still coupled by name. (b) A runtime DI container. That adds indirection with no type benefit over plain function arguments.

**2. Route factories return Hono sub-apps that the app chains with `.route()`.**

- `createChatRoutes(opts)` returns `Hono<ChatEnv, Schema>`, where `ChatEnv` declares only `Variables: { user: { id: string } }` and the bindings the accessors use. The app mounts it with `.route("/api/ai", createChatRoutes({...}))`, so the static chain and `AppType` are preserved.
- **Spike first (task 1):** confirm that a sub-app typed with a narrower `Env` mounts into `Hono<Env>` without casts, and that `InferResponseType<typeof api.ai.chat.$post>` still resolves in `apps/web`. If the narrower env does not compose, the fallback is to make each factory generic, `createChatRoutes<E extends ChatEnv>(...)`, and have the app pass `Env`. Either way the package never imports `Env`.
- **Spike result (task 1.1):** a sub-app typed with a narrow env (`Variables: { user: { id: string } }`) mounts into `Hono<Env>` via `.route()` with no casts, and `InferResponseType` / `InferRequestType` for its routes resolve in `apps/web`. But the accessors passed to a factory (`adapter`, `history`, `limiter`) must read the app's bindings (`c.env.AI`, `c.var.user`), so the shipped factories use the generic-factory shape from the fallback: `createChatRoutes<E extends Env, Schema>(...)` and `rateLimit<E extends Env>(...)`, and the app passes its `Env` as the type argument. The package still never imports `Env`. One internal `as unknown as Context<E>` in `createChatRoutes` is needed because Hono normalizes the env type inside handlers and TypeScript cannot relate it back to a generic `E`.
- Alternative: export only handlers and let the app define routes. That keeps typing trivial but leaves validation and streaming wiring duplicated in every app, which is the coupling we are removing.

**3. Package contents.**

| Package | Contains | Stays in `apps/api` |
|---|---|---|
| `hono-kit` | `validate()`, `rateLimit()` with `byClientIp` and `byUserId`, `apiSecurity({ maxBodyBytes })` (secureHeaders + csrf + bodyLimit with JSON 413), `jsonErrors(app)` (notFound and onError) | The list of auth paths to limit, `MAX_BODY_BYTES` |
| `auth` | `createAuth(options)` (Better Auth with the limiter disabled, `cf-connecting-ip`, the sign-up hook calling `signUpAllowed`, `baseURL` with allowed hosts), `sessionMiddleware()`, `parseList()` for comma-separated vars | `lib/auth.ts` as wiring: reads env vars, builds email callbacks with `waitUntil` + `lib/email.ts`, builds social credentials (with feature markers). `routes/auth-config.ts` |
| `ai-chat` | `createChatRoutes()`, `fitToBudget()`, `persistAssistantReply()`, the `HistoryStore` interface (`list()`, `append()`) | `CHAT_SYSTEM_PROMPT`, `createWorkersAiChat` + gateway metadata, the Conversation DO and its naming, which satisfy `HistoryStore` |

- `ai-chat` depends on `@tanstack/ai` for AI and on `@cf-ai-spa/hono-kit` for `validate()`. The Workers AI adapter (`@cloudflare/tanstack-ai`) is constructed in the app and passed in, so the package can use any TanStack AI adapter and its tests need no Workers runtime.
- `ChatRequestSchema` stays in `packages/shared` (owned by the app's model allowlist). `ai-chat` accepts any zod schema whose output matches its exported `ChatRequest` type (`{ messages: ChatTurn[]; model?: string; forwardedProps?: { conversationId?: string } }`).
- `auth` does not import `cloudflare:workers`. The app's email callbacks call `waitUntil`, so the package stays runtime-neutral apart from the D1 database it is given.

**4. Feature markers stay in the app.**

The email and social-login markers keep living in `apps/api/src/lib/auth.ts` (now wiring) and `routes/auth-config.ts`. Packages expose optional options (`email?`, `socialProviders`) and contain no `@feature` markers, so removing a feature never touches `packages/`. Each `removeLines` and `replacements` pattern that targets a moved line is re-pointed, and the manifest pattern tests verify every pattern still matches.

**5. The boundary is enforced by lint.**

- A Biome override for `packages/**` uses `noRestrictedImports` to forbid `@cf-ai-spa/api` and relative paths into `apps/`.
- A small check run by `pnpm lint` fails if any `packages/*/package.json` depends on an `apps/*` package.
- If Biome's restricted-import patterns cannot express relative-path globs, the same check script also scans `packages/**/src` imports. That is decided in the spike and does not change the spec.

**6. Per-package tests.**

- `hono-kit` and `ai-chat` use plain Vitest (Node). Rate-limit and validation tests use `app.request()` with a fake `RateLimit`. Chat tests mock `chat()` from `@tanstack/ai` and use an in-memory `HistoryStore`.
- `auth` uses `@cloudflare/vitest-plugin` with an inline miniflare D1 database and the app's Better Auth migration (read from `apps/api/migrations` by the test config only, as test fixture data, not a source import). Alternative: copy the SQL into the package. Rejected because it would drift from the app's migrations.
- There is no Vitest workspace. Packages run through `pnpm -r run test`.

**7. No `api-worker` or `ai-integration` delta.**

`apps/api/src/env.ts` remains the single typed `Env`, and package handlers receive bindings through accessors typed against it at the composition point. The existing requirements still hold, so only `monorepo-workspace` changes.

## Risks / Trade-offs

- [Narrower sub-app env doesn't compose with `.route()`] → Spike in task 1, with the generic-factory fallback from decision 2.
- [Accessor indirection makes simple code harder to read for forkers] → Each package ships a short `AGENTS.md` with a copy-paste wiring example, and `apps/api/src/index.ts` comments point to it.
- [Pattern drift in `features.json`] → Manifest tests already fail on unmatched patterns. Run the full scaffold matrix (`scripts/ci/scaffold-check.sh`) locally before merging.
- [Better Auth types leak through `createAuth`'s return type into `Variables.auth`] → Export `type Auth = ReturnType<typeof createAuth>` from the package and keep the app's `Env` using that alias.
- [The `auth` test config reads app migrations, a soft coupling] → Limited to test config, and the boundary check is scoped to `src/`.

## Migration Plan

- Internal refactor with no deploy-visible change. Land after `create-starter-cli` and `production-readiness` are archived.
- Move one package at a time (`hono-kit`, then `auth`, then `ai-chat`), keeping the `apps/api` suite green after each.
- Rollback is reverting the commits. No data, binding or migration changes.

## Open Questions

- Package name `hono-kit` versus something broader such as `worker-kit` if later non-Hono helpers join it. It can be renamed cheaply while the package is internal.
