# AGENTS.md

## Architecture

This is a pnpm monorepo that deploys as a single Cloudflare Worker with static assets (SPA). API internals (DOs, Workflows, route wiring, auth wiring, test helpers) are documented in `apps/api/AGENTS.md`; UI package notes in `packages/ui/AGENTS.md`.

### Unified Worker Deployment

The Worker serves both the API and the SPA from a single deployment. It is built and deployed with the `cf` CLI from `apps/api`, configured by `apps/api/cloudflare.config.ts` (the Worker: bindings, exports, modes) and `apps/api/wrangler.config.ts` (build and dev server settings; `cf` uses the Wrangler bundler). There is no `wrangler.jsonc`, and Wrangler commands ignore these files: use `cf`, never `wrangler`.

- `worker.entrypoint: "src/index.ts"` — Hono app handles API routes
- `assetsDirectory: "../web/dist"` (wrangler.config.ts) — Vite build output served as static assets
- `worker.assets.runWorkerFirst: ["/api/*"]` — API routes hit the Worker before the SPA fallback
- `worker.assets.notFoundHandling: "single-page-application"` — Non-file requests get `index.html` for client-side routing

Without `runWorkerFirst`, ALL non-file requests (including `/api/*`) return the SPA `index.html` instead of reaching the Worker.

### AI Integration

- **Gateway**: AI Gateway configured via `gateway: "default"` for rate limiting, caching, and observability
- **Message model**: TanStack AI uses `ModelMessage` with roles `"user" | "assistant" | "tool"` only. System prompts go in a separate `systemPrompts` string array, NOT as messages
- **Streaming**: `chat()` returns a stream, `toHttpResponse()` converts it. On the client, `useChat({ connection: fetchHttpStream("/api/ai/chat") })`
- **Text parts**: `TextPart` has `.content` (not `.text`)
- **Gateway routing**: chat and the agent Workflow pass `binding: env.AI` and `gateway: { id: env.AI_GATEWAY_ID, metadata: { userId, ... } }` so AI Gateway spend limits can scope per user. Locally `apps/api/.dev.vars` sets `AI_GATEWAY_ID=default`
- **Model allowlist**: `ALLOWED_MODELS` / `DEFAULT_MODEL` in `packages/shared/src/schemas/chat.ts`, with display metadata and supported reasoning efforts per model in `CHAT_MODELS`. Model and effort travel in `forwardedProps` (where `useChat` sends them; a top-level `model` is ignored) and `ChatRequestSchema` rejects ids outside the allowlist and efforts the model lacks. Never accept arbitrary model strings from clients
- **System prompts are server-owned**: `CHAT_SYSTEM_PROMPT` stays in the app (`apps/api/src/prompts.ts`, an import-free module so Node tooling can load it; `routes/ai.ts` re-exports it) and is passed to `createChatRoutes()` from `@cf-ai-spa/ai-chat` (`packages/ai-chat/AGENTS.md`), which owns the route, never the prompt. `ChatRequestSchema` rejects client `"system"` messages and drops the other AG-UI wire roles the client echoes back (`reasoning`, `tool`, `activity`)
- **Cost caps**: `MAX_MESSAGE_CHARS` / `MAX_WIRE_MESSAGES` / `MAX_CONTEXT_CHARS` in `chat.ts`. The rate limiter counts requests, not tokens; `fitToBudget()` (`packages/ai-chat/src/context.ts`) trims history to `MAX_CONTEXT_CHARS` as a sliding window
- **Run telemetry**: each chat run emits an `ai.chat` event (model, usage, timing, outcome; no content unless `AI_TELEMETRY_CONTENT=on`), see `apps/api/AGENTS.md`
- **Persisted conversations**: with a `conversationId`, the Conversation DO's history is authoritative and only the client's new user turn is used, so clients can't rewrite earlier turns

<!-- @feature:sandbox:begin -->
<!-- @feature:evals:begin -->
### Evals

`apps/evals` (`@cf-ai-spa/evals`) runs promptfoo outside the Worker and outside `pnpm test`; every run calls real, billed Workers AI through the gateway. `chat-run.ts` builds a request with the app's own pieces (`CHAT_SYSTEM_PROMPT` from `@cf-ai-spa/api/prompts`, `ChatRequestSchema`, `fitToBudget()`, `createCloudflareText` over REST), so a prompt, allowlist or budget change shows up in evals without editing them. The cases in `apps/evals/cases/` are illustrative examples for adopters to replace; don't treat them as product requirements. Details in `apps/evals/README.md`.

- `pnpm eval` is deterministic only; the LLM judge (`eval:judge`) and red teaming (`eval:redteam`) are separate commands and configs so nothing graded runs by accident. Credentials are in `apps/evals/.env`, never `.dev.vars`
- promptfoo can't share a providers file (it inlines the nested `file://provider.ts`), so each `promptfooconfig*.yaml` lists its models; `apps/evals` tests check they match and stay within `ALLOWED_MODELS`
- The red-team config holds a copy of `CHAT_SYSTEM_PROMPT`; a test fails if it drifts
- `.github/workflows/evals.yml` is manual, plus a PR check that stays off until the repository variable `EVALS_ON_PR` is `true`
<!-- @feature:evals:end -->

### Package boundary

Server feature packages under `packages/` (`hono-kit`, `auth`, `ai-chat`) are building blocks; `apps/api` is a composition of them. A package never imports an app's `Env`, binding names or optional-feature ids (`@feature:*`). It declares the minimal binding types it needs and the app passes bindings in through options or accessors (`rateLimit({ limiter: (c) => c.env.AI_RATE_LIMITER, ... })`). Package route factories are generic over the app's `Env` (the app passes it as the type argument, e.g. `createChatRoutes<Env, ...>`) and return Hono sub-apps, mounted in `apps/api/src/index.ts` with `.route()` so `AppType` inference is unchanged. `pnpm lint` enforces this: a Biome `noRestrictedImports` override for `packages/**`, plus `scripts/check-package-boundaries.ts` for `package.json` dependencies and relative imports into `apps/`.

### Containers

- Containers need Docker for local dev: `wrangler.config.ts` sets `dev.enableContainers: false` and `vitest.config.ts` sets `containers: false` (tests are Docker-free); `pnpm run dev:containers` passes `--enable-containers` and needs Docker running

<!-- @feature:sandbox:end -->
### Local development

- **Workers AI is remote and billed**: the `AI` binding has `dev: { remote: true }`, so `pnpm dev` (`cf dev`) needs `cf auth login` before it starts (`cf` keeps its own credentials, separate from Wrangler's), and chat and agent tasks call real Workers AI. Tests use `remoteBindings: false` and mock it. Don't exercise chat in a dev session unless the task needs it
- **Inspect local state**: with `pnpm dev` running, Local Explorer is at `http://localhost:8788/cdn-cgi/local/explorer`; its OpenAPI API at `/cdn-cgi/local/explorer/api` reads and edits D1/KV/R2/DO/Workflow data and queries traces and logs (read-only SQL), which is the quickest way to debug a failing request
- **Seed and reset**: `pnpm local:seed` creates `dev@example.com` / `dev-password-123` through the real sign-up route (loopback only, needs the dev server up). `pnpm local:reset` deletes `apps/api/.cloudflare/state` and re-applies migrations; stop `pnpm dev` first

### API conventions

- `index.ts` exports `AppType`; the SPA calls the API through `api` (`hono/client`) in `apps/web/src/lib/api.ts`, typed via TypeScript project references to `apps/api`. Don't hand-write response types in the web app — use `InferResponseType`
- `/api/*` gets `secureHeaders()`, `csrf()`, `bodyLimit` (4 MB) and JSON `notFound`/`onError` handlers. SPA responses never reach the Worker, so their headers (CSP etc.) live in `apps/web/public/_headers`. Keep the CSP's `img-src` free of remote origins: model output is rendered as Markdown

### Authentication

Auth uses Better Auth, running in the Worker (wiring in `apps/api/AGENTS.md`). The SPA uses `authClient` from `apps/web/src/lib/auth-client.ts`. There is no auth bypass; local dev and tests sign up with email and password.

## Conventions

### TypeScript

- TypeScript 7 everywhere (no `baseUrl`; side-effect imports are checked, hence `types: ["vite/client"]` in the web app)
- `apps/api` is a composite project (`tsc -b` emits declarations to `dist/types`); `apps/web` references it so `AppType` resolves. Tests are typechecked via `apps/api/tsconfig.test.json`
- Binding types: `env.ts` is hand-written (more precise than generated types). `apps/api/config.check.ts` (part of `tsconfig.test.json`) infers the bindings from `cloudflare.config.ts` with `InferEnv` and fails typecheck when one is missing from `env.ts` or does not fit its type, or when the Durable Object classes in `worker.exports` differ from `DurableNamespaces`. No type generation step: `wrangler.config.ts` sets `types.generate: false`
- Durable Objects are reached through `exports` from `cloudflare:workers` (`exports.Conversation`), not env bindings, so each Preview gets its own namespaces. `env.ts` declares `Cloudflare.GlobalProps` so `exports` is typed
- Use `.js` extensions in imports (ESM resolution)

### UI Components

- AI Elements are exported via `@cf-ai-spa/ui/ai-elements` (separate subpath to keep streamdown/shiki out of the main entry chunk)
- Use `React.ComponentProps<>` for prop types (React 19 ref forwarding)
- Use shadcn color tokens: `bg-primary`, `text-muted-foreground`, `border-border`, etc.
<!-- @feature:chat-demo:begin -->
- The `/chat` demo lives in `apps/web/src/features/chat/` (page, messages, prompt, settings hook, context meter) plus the thin `routes/chat.tsx`. It sends `{ model, effort }` in `sendMessage(content, { body })` on every message. The `chat-demo` feature removes it; the chat API and the ai-elements stay
<!-- @feature:chat-demo:end -->
- Dark mode uses the `.dark` class on `<html>`, toggled by the theme button

### Testing

- Run `pnpm run test` (uses `pnpm -r run test`; there is no vitest workspace — the Cloudflare plugin is incompatible with workspace mode)
- Never call real Workers AI or containers in tests — mock them (helpers and patterns in `apps/api/AGENTS.md`)

<!-- @feature:template:begin -->
### Optional features (template maintainers)

`pnpm customize` can remove the features listed in `scripts/customize/features.json`. Keep them removable:

- Wrap lines that belong to one feature in comment lines `@feature:<id>:begin` and `@feature:<id>:end` (use `//` in TypeScript and JSONC, an HTML comment in Markdown, `#` in dotenv). Markers nest and are always stripped from a new project.
- **Never put a marker on or inside an `import` or `export` statement.** Biome's `organizeImports` sorts them and separates a marker from its partner. Remove those lines, single table rows and single-line bullets with `removeLines` in the manifest, and edits inside one line with `replacements`. Tests check that every pattern still matches.
- A new feature needs a manifest entry, markers or patterns for everything it touches (including `apps/api/cloudflare.config.ts`, which builds every mode from one function), and a cell in the scaffold CI matrix. Typecheck and tests must pass with the feature removed.
- Text that should only exist in the template repository, like this section, goes in a region with the reserved id `template`.
<!-- @feature:template:end -->

## Going Live

`docs/go-live.md` is the runbook for the steps that need Docker, the Cloudflare account, or GitHub (resource creation, AI Gateways, secrets, Workers Builds, previews, production). Don't deploy, create resources, or set secrets without the user's go-ahead.

## Gotchas

- **pnpm 12 build approval**: After `pnpm install`, run `pnpm approve-builds` to allow transitive build scripts
- **Placeholder binding IDs**: `cloudflare.config.ts` has placeholder D1 ids (`00000000-0000-4000-8000-00000000000{1,2}`, valid UUIDs because `cf d1 migrations apply --local` and `cf dev` key local data by id) and `YOUR_KV_NAMESPACE_ID` / `YOUR_STAGING_KV_NAMESPACE_ID`. Create resources with `cf d1 create --name …` / `cf kv namespaces create --title …` and replace them
- **Modes**: `cloudflare.config.ts` builds the Worker for a mode. No `--mode` (and Vitest's `test`) = production (`cf-ai-spa`), `--mode staging` = `cf-ai-spa-staging`, and any other mode throws. `isPreview` (set by `cf previews deploy`) changes the rate limiter namespaces, adds `BETTER_AUTH_ALLOWED_HOSTS` and drops the Workflow export. A new binding goes in the one `env` object; put per-stage values in the `Stage` records
- **`apps/api/.dev.vars`**: Needs `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL=http://localhost:5173` (the Vite origin, because Better Auth checks `Origin` for CSRF). `cf dev` reads it from next to `cloudflare.config.ts`. It is gitignored; `pnpm local:setup` creates it from `apps/api/.dev.vars.example`
- **`cf` runs from `apps/api`**: `pnpm --dir apps/api exec cf …` from the root. `cf d1 migrations apply <DATABASE_ID>` takes the id, not the name or binding, and targets the **remote** database unless `--local` is passed
- **Better Auth schema changes**: Adding a Better Auth plugin may need new tables. Generate the SQL with `getMigrations(auth.options).compileMigrations()` and save it as a new numbered file in `apps/api/migrations/`. Never edit an applied migration
- **Account-global names**: Workflow names and container `name`s are account-global, so the staging `Stage` uses `-staging` names. Previews bind to the stage's deployed Workflow (its code) and get their own Durable Object namespaces and container app
- **Durable Object classes are declared, not migrated**: `worker.exports` lists each live class (`exports.durableObject({ storage: "sqlite" })`). To rename or delete one, keep a tombstone (`state: "renamed" | "deleted"`) until a deploy reports it stale. Such releases must use `cf deploy`, not a version upload, and cannot be rolled back past the change
- **Vitest workspace**: Don't add a `vitest.workspace.ts` — the Cloudflare plugin's `cloudflare:test` module isn't found when orchestrated via workspace mode. Use `pnpm -r run test` instead
- **Vitest 5**: on vitest 5.1 with `@cloudflare/vitest-plugin` 1.11 (peer `^4.1 || ^5`). It reads `cloudflare.config.ts` through its `config` option (mode `test`). It builds container images before tests unless `containers: false` is set in `vitest.config.ts` (it is), so tests don't need Docker
- **TanStack AI 1.x**: `chat()` and `useChat()` require a `threadId`. The server derives its own (the conversation id or a random id; in the agent Workflow, its instance id) and never trusts one from the client. The old `@cloudflare/tanstack-ai` adapter peers `@tanstack/ai` `<1.0.0`; use `@tanstack/ai-cloudflare` instead. It optionally peers `@cloudflare/workers-types` `^4`, so `pnpm peers check` warns while the repo is on v5; that is expected. `replyText()` in `agent-task.ts` accepts both the string and the `ChatResult` return of `chat({ stream: false })`
- **Rate limits**: Better Auth's built-in limiter is disabled (its in-memory store is per isolate on Workers). New credential- or email-sending auth endpoints must be added to the `AUTH_RATE_LIMITER` path list in `index.ts`
- **Security overrides**: `pnpm-workspace.yaml` `overrides` patch vulnerable transitive deps (katex, shell-quote, sharp). Remove each once its parent ships a fixed range; CI runs `pnpm audit --prod --audit-level high`
- **Node**: `.node-version` (26) is used by CI; `engines` requires >=26 and `engineStrict` makes `pnpm install` fail on older Node
