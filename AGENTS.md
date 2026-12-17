# AGENTS.md

## Architecture

This is a pnpm monorepo that deploys as a single Cloudflare Worker with static assets (SPA). API internals (DOs, Workflows, route wiring, auth wiring, test helpers) are documented in `apps/api/AGENTS.md`; UI package notes in `packages/ui/AGENTS.md`.

### Unified Worker Deployment

The Worker serves both the API and the SPA from a single deployment:

- `main: "apps/api/src/index.ts"` — Hono app handles API routes
- `assets.directory: "apps/web/dist"` — Vite build output served as static assets
- `assets.run_worker_first: ["/api/*"]` — API routes hit the Worker before the SPA fallback
- `assets.not_found_handling: "single-page-application"` — Non-file requests get `index.html` for client-side routing

Without `run_worker_first`, ALL non-file requests (including `/api/*`) return the SPA `index.html` instead of reaching the Worker.

### AI Integration

- **Model**: `@cf/zai-org/glm-5.3`
- **Adapter**: `@tanstack/ai-cloudflare` (`createCloudflareText`) creates a TanStack AI adapter from the `env.AI` binding
- **Gateway**: AI Gateway configured via `gateway: "default"` for rate limiting, caching, and observability
- **Message model**: TanStack AI uses `ModelMessage` with roles `"user" | "assistant" | "tool"` only. System prompts go in a separate `systemPrompts` string array, NOT as messages
- **Streaming**: `chat()` returns a stream, `toHttpResponse()` converts it. On the client, `useChat({ connection: fetchHttpStream("/api/ai/chat") })`
- **Text parts**: `TextPart` has `.content` (not `.text`)
- **Gateway routing**: chat and the agent Workflow pass `binding: env.AI` and `gateway: { id: env.AI_GATEWAY_ID, metadata: { userId, ... } }` so AI Gateway spend limits can scope per user. Locally `.dev.vars` sets `AI_GATEWAY_ID=default`
- **Model allowlist**: `ALLOWED_MODELS` / `DEFAULT_MODEL` in `packages/shared/src/schemas/chat.ts`. Never accept arbitrary model strings from clients
- **System prompts are server-owned**: `CHAT_SYSTEM_PROMPT` stays in the app (`routes/ai.ts`) and is passed to `createChatRoutes()` from `@cf-ai-spa/ai-chat` (`packages/ai-chat/AGENTS.md`), which owns the route, never the prompt. `ChatRequestSchema` rejects client `"system"` messages and drops the other AG-UI wire roles the client echoes back (`reasoning`, `tool`, `activity`)
- **Cost caps**: `MAX_MESSAGE_CHARS` / `MAX_WIRE_MESSAGES` / `MAX_CONTEXT_CHARS` in `chat.ts`. The rate limiter counts requests, not tokens; `fitToBudget()` (`packages/ai-chat/src/context.ts`) trims history to `MAX_CONTEXT_CHARS` as a sliding window
- **Persisted conversations**: with a `conversationId`, the Conversation DO's history is authoritative and only the client's new user turn is used, so clients can't rewrite earlier turns

<!-- @feature:sandbox:begin -->
### Package boundary

Server feature packages under `packages/` (`hono-kit`, `auth`, `ai-chat`) are building blocks; `apps/api` is a composition of them. A package never imports an app's `Env`, binding names or optional-feature ids (`@feature:*`). It declares the minimal binding types it needs and the app passes bindings in through options or accessors (`rateLimit({ limiter: (c) => c.env.AI_RATE_LIMITER, ... })`). Package route factories are generic over the app's `Env` (the app passes it as the type argument, e.g. `createChatRoutes<Env, ...>`) and return Hono sub-apps, mounted in `apps/api/src/index.ts` with `.route()` so `AppType` inference is unchanged. `pnpm lint` enforces this: a Biome `noRestrictedImports` override for `packages/**`, plus `scripts/check-package-boundaries.ts` for `package.json` dependencies and relative imports into `apps/`.

### Containers

- Containers need Docker for local dev: `wrangler.jsonc` sets `dev.enable_containers: false` (also what keeps tests Docker-free); `pnpm run dev:containers` passes `--enable-containers` and needs Docker running

<!-- @feature:sandbox:end -->
### Local development

- **Workers AI is remote and billed**: the `ai` binding is `remote: true` (all three configs), so `pnpm dev` chat and agent tasks call real Workers AI and need `wrangler login`. Tests use `remoteBindings: false` and mock it. Don't exercise chat in a dev session unless the task needs it
- **Inspect local state**: with `pnpm dev` running, Local Explorer is at `http://localhost:8788/cdn-cgi/local/explorer`; its OpenAPI API at `/cdn-cgi/local/explorer/api` reads and edits D1/KV/R2/DO/Workflow data and queries traces and logs (read-only SQL), which is the quickest way to debug a failing request
- **Seed and reset**: `pnpm local:seed` creates `dev@example.com` / `dev-password-123` through the real sign-up route (loopback only, needs the dev server up). `pnpm local:reset` deletes `.wrangler/state` and re-applies migrations; stop `pnpm dev` first

### API conventions

- `index.ts` exports `AppType`; the SPA calls the API through `api` (`hono/client`) in `apps/web/src/lib/api.ts`, typed via TypeScript project references to `apps/api`. Don't hand-write response types in the web app — use `InferResponseType`
- `/api/*` gets `secureHeaders()`, `csrf()`, `bodyLimit` (4 MB) and JSON `notFound`/`onError` handlers. SPA responses never reach the Worker, so their headers (CSP etc.) live in `apps/web/public/_headers`. Keep the CSP's `img-src` free of remote origins: model output is rendered as Markdown

### Authentication

Auth uses Better Auth, running in the Worker (wiring in `apps/api/AGENTS.md`). The SPA uses `authClient` from `apps/web/src/lib/auth-client.ts`. There is no auth bypass; local dev and tests sign up with email and password.

## Conventions

### TypeScript

- All packages use strict mode with `verbatimModuleSyntax`
- TypeScript 7 everywhere (no `baseUrl`; side-effect imports are checked, hence `types: ["vite/client"]` in the web app)
- Worker code extends `@cf-ai-spa/tsconfig/worker` (no DOM types, includes `@cloudflare/workers-types`)
- `apps/api` is a composite project (`tsc -b` emits declarations to `dist/types`); `apps/web` references it so `AppType` resolves. Tests are typechecked via `apps/api/tsconfig.test.json`
- Binding types: `env.ts` is hand-written (more precise than generated types) and checked against `wrangler types` output (`apps/api/worker-configuration.d.ts`, gitignored, regenerated by `pnpm run cf-typegen`, postinstall and typecheck). Adding a binding to `wrangler.jsonc` without adding it to `env.ts` fails typecheck at `BindingsMatchWrangler`
- Web code extends `@cf-ai-spa/tsconfig/web` (DOM types, `react-jsx`)
- Use `.js` extensions in imports (ESM resolution)
- Packages never import app `Env`, binding names or feature ids; apps are compositions (see "Package boundary")

### UI Components

- Base shadcn components live in `packages/ui/src/components/`
- AI Elements (Conversation, Message, Suggestion, Shimmer) live in `packages/ui/src/components/ai-elements/`
- AI Elements are exported via `@cf-ai-spa/ui/ai-elements` (separate subpath to keep streamdown/shiki out of the main entry chunk)
- Use `React.ComponentProps<>` for prop types (React 19 ref forwarding)
- Use `cn()` from `packages/ui/src/lib/utils.ts` for className merging
- Use shadcn color tokens: `bg-primary`, `text-muted-foreground`, `border-border`, etc.
- Dark mode uses the `.dark` class on `<html>`, toggled by the theme button

### Testing

- Run `pnpm run test` (uses `pnpm -r run test`; there is no vitest workspace — the Cloudflare plugin is incompatible with workspace mode)
- Never call real Workers AI or containers in tests — mock them (helpers and patterns in `apps/api/AGENTS.md`)

<!-- @feature:template:begin -->
### Optional features (template maintainers)

`pnpm customize` can remove the features listed in `scripts/customize/features.json`. Keep them removable:

- Wrap lines that belong to one feature in comment lines `@feature:<id>:begin` and `@feature:<id>:end` (use `//` in TypeScript and JSONC, an HTML comment in Markdown, `#` in dotenv). Markers nest and are always stripped from a new project.
- **Never put a marker on or inside an `import` or `export` statement.** Biome's `organizeImports` sorts them and separates a marker from its partner. Remove those lines, single table rows and single-line bullets with `removeLines` in the manifest, and edits inside one line with `replacements`. Tests check that every pattern still matches.
- A new feature needs a manifest entry, markers or patterns for everything it touches in every `wrangler.jsonc` block, and a cell in the scaffold CI matrix. Typecheck and tests must pass with the feature removed.
- Text that should only exist in the template repository, like this section, goes in a region with the reserved id `template`.
<!-- @feature:template:end -->

## Going Live

`docs/go-live.md` is the runbook for the steps that need Docker, the Cloudflare account, or GitHub (resource creation, AI Gateways, secrets, Workers Builds, previews, production). Don't deploy, create resources, or set secrets without the user's go-ahead.

## Gotchas

- **pnpm 12 build approval**: After `pnpm install`, run `pnpm approve-builds` to allow transitive build scripts
- **Placeholder binding IDs**: `wrangler.jsonc` has `YOUR_D1_DATABASE_ID` / `YOUR_KV_NAMESPACE_ID` (production) and `YOUR_STAGING_*` (staging) — create resources with `wrangler d1 create` / `wrangler kv namespace create` and replace them
- **Environments**: Top level of `wrangler.jsonc` = production (`cf-ai-spa`), `env.staging` = `cf-ai-spa-staging`. Bindings and vars are non-inheritable — when adding a binding, add it to BOTH the top level and `env.staging`. Deploy production with `--env=""` (explicit) and staging with `--env staging`
- **`.dev.vars`**: Needs `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL=http://localhost:5173` (the Vite origin, because Better Auth checks `Origin` for CSRF). It is gitignored; copy it from `.dev.vars.example`
- **Better Auth schema changes**: Adding a Better Auth plugin may need new tables. Generate the SQL with `getMigrations(auth.options).compileMigrations()` and save it as a new numbered file in `apps/api/migrations/`. Never edit an applied migration
- **Bindings are declared twice**: every binding/var exists at the top level (production) AND under `env.staging`. DO bindings and Workflows also go under `env.staging.previews`. Workflow names and container `name`s are account-global, so staging uses `-staging` names. DO-managed containers cannot be declared under `previews` (wrangler rejects it)
- **DO migrations are append-only**: add a new `tag` to `migrations` (both envs) for class changes; such releases must use `wrangler deploy`, not `versions upload`
- **Vitest workspace**: Don't add a `vitest.workspace.ts` — the Cloudflare plugin's `cloudflare:test` module isn't found when orchestrated via workspace mode. Use `pnpm -r run test` instead
- **Vitest 5**: on vitest 5.1 with `@cloudflare/vitest-plugin` 1.11 (peer `^4.1 || ^5`). The plugin builds container images before tests unless `dev.enable_containers` is false in `wrangler.jsonc` (it is), so tests don't need Docker
- **TanStack AI 1.x**: `chat()` and `useChat()` require a `threadId`. The server derives its own (the conversation id or a random id; in the agent Workflow, its instance id) and never trusts one from the client. The old `@cloudflare/tanstack-ai` adapter peers `@tanstack/ai` `<1.0.0`; use `@tanstack/ai-cloudflare` instead. It optionally peers `@cloudflare/workers-types` `^4`, so `pnpm peers check` warns while the repo is on v5; that is expected. `replyText()` in `agent-task.ts` accepts both the string and the `ChatResult` return of `chat({ stream: false })`
- **Rate limits**: Better Auth's built-in limiter is disabled (its in-memory store is per isolate on Workers). New credential- or email-sending auth endpoints must be added to the `AUTH_RATE_LIMITER` path list in `index.ts`
- **Security overrides**: `pnpm-workspace.yaml` `overrides` patch vulnerable transitive deps (katex, shell-quote, sharp). Remove each once its parent ships a fixed range; CI runs `pnpm audit --prod --audit-level high`
- **Node**: `.node-version` (26) is used by CI; `engines` requires >=26 and `engineStrict` makes `pnpm install` fail on older Node
