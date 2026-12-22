# CF AI SPA

A production-ready monorepo starter template for building AI-powered single-page applications on Cloudflare.

<!-- @feature:template:begin -->
## Quick start

```bash
npm create cf-edge-spa@latest my-app
cd my-app
pnpm dev
```

This downloads the template, names the project after the directory, removes the parts you don't want, installs dependencies and sets up local development. It needs Node.js 26 or later and pnpm, and it never touches your Cloudflare account: creating resources and deploying are separate steps, in [docs/go-live.md](docs/go-live.md).

Useful flags: `--features sandbox,email` (the features to keep, default `all`; see the list in [docs/customizing.md](docs/customizing.md)), `--name`, `--dry-run` (print everything and change nothing) and `--no-prompt` (never ask a question, for scripts and coding agents).

Cloned this repository, or used GitHub's "Use this template"? Run `pnpm customize` yourself, as described in [docs/customizing.md](docs/customizing.md), then continue with [Getting Started](#getting-started).
<!-- @feature:template:end -->

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TanStack Router (file-based), Vite |
| Backend | Hono on Cloudflare Workers |
| AI | Workers AI (Kimi K2.7 Code), TanStack AI, AI Gateway |
| Design | shadcn/ui, Tailwind CSS v4 |
| Storage | D1 (SQL), KV (key-value), R2 (objects) |
| Stateful | Durable Objects (SQLite) |
| Containers | Code sandbox (Sandbox SDK 1.0 model) |
| Workflows | Durable agent tasks |
| Auth | Better Auth (email/password), sessions in D1 |
| Social login | GitHub and Google |
| Email | Email Service (verification and password reset) |
| Ops | Workers Logs + Traces + Issues, Rate Limiting bindings, AI Gateway spend limits |
| Tooling | Biome (lint/format), Vitest, Lefthook, GitHub Actions |
| Package Manager | pnpm 12 with workspaces |

## Getting Started

### Prerequisites

- Node.js >= 26 (the current LTS line; `pnpm install` refuses older versions)
- pnpm 12 (`corepack enable && corepack prepare pnpm@12.6.0 --activate`)
- A Cloudflare account (for Workers AI and deployment)

### Setup

```bash
# Install dependencies
pnpm install

# Approve build scripts (required by pnpm 12)
pnpm approve-builds

# Create apps/api/.dev.vars (with a generated auth secret) and apply the local database schema
pnpm local:setup

# Sign in to Cloudflare with the cf CLI (needed for Workers AI, so `pnpm dev` needs it too)
pnpm --dir apps/api exec cf auth login
```

The Worker is built, run and deployed with Cloudflare's [`cf` CLI](https://developers.cloudflare.com/cf/), configured by `apps/api/cloudflare.config.ts` (the Worker and its bindings) and `apps/api/wrangler.config.ts` (build and dev server settings). `cf` keeps its own login, separate from Wrangler's. It runs from `apps/api`: from the repository root use `pnpm --dir apps/api exec cf …`.

If something doesn't work, `pnpm local:doctor` checks your Node and pnpm versions, `apps/api/.dev.vars` and the local database, and prints the command that fixes each problem. Add `--docker` to also check Docker (only needed for `dev:containers`) and `--account` to check your Cloudflare login. `pnpm local:setup` is safe to run again: it never overwrites `apps/api/.dev.vars`, and it applies only new migrations.

### Create Cloudflare Resources

`apps/api/cloudflare.config.ts` has placeholder IDs that need to be replaced. Production and staging each get their own resources, set in the `production` and `staging` records at the top of the file. Run these in `apps/api`:

```bash
# Production
pnpm exec cf d1 create --name cf-ai-spa-db                       # → production d1.id
pnpm exec cf kv namespaces create --title cf-ai-spa-kv           # → production kvId
pnpm exec cf r2 buckets create --name cf-ai-spa-bucket

# Staging
pnpm exec cf d1 create --name cf-ai-spa-db-staging               # → staging d1.id
pnpm exec cf kv namespaces create --title cf-ai-spa-kv-staging   # → staging kvId
pnpm exec cf r2 buckets create --name cf-ai-spa-bucket-staging
```

### Development

```bash
# Start both frontend (Vite :5173) and backend (cf dev :8788) — no Docker needed
pnpm run dev
```

<!-- @feature:sandbox:begin -->
To run the code sandbox container too (requires Docker running):

```bash
pnpm run dev:containers
```

`pnpm run dev` disables containers, so everything except `/api/sandbox/*` and the sandbox step of agent tasks works without Docker; those return 503 / error locally.

<!-- @feature:sandbox:end -->

Open http://localhost:5173 — the Vite dev server proxies `/api/*` requests to the Worker on port 8788.

### Local Auth

Auth is real locally too, with no bypass flag. `pnpm local:setup` already applied the D1 schema, so sign up with email and password at http://localhost:5173/sign-in. After pulling new migrations, run `pnpm local:setup` again.

`apps/api/.dev.vars` needs `BETTER_AUTH_SECRET` (`openssl rand -base64 32`, generated for you by `pnpm local:setup`) and `BETTER_AUTH_URL=http://localhost:5173`.

To test social login, create OAuth apps with the callback URLs in `apps/api/.dev.vars.example` and set the matching `*_CLIENT_ID` / `*_CLIENT_SECRET`. A provider is only enabled when both values are present.

### Workers AI is real locally

KV, D1, R2 and Durable Objects are simulated on your machine, but Workers AI has no local simulation. The `AI` binding has `dev: { remote: true }`, so chat and agent tasks in `pnpm dev` call real Workers AI through your AI Gateway. `cf dev` opens that remote connection when it starts, so it needs `cf auth login` first, and AI calls are **billed to your Cloudflare account**. Tests never reach it: they run with `remoteBindings: false` and mock the AI binding.

### Seed and reset local data

```bash
pnpm local:seed                  # with `pnpm dev` running: create dev@example.com / dev-password-123
pnpm local:reset                 # stop `pnpm dev` first: delete apps/api/.cloudflare/state, then re-run local:setup
pnpm local:reset --dry-run       # show what would be removed
```

`local:seed` signs up through the real sign-up endpoint, is safe to run again, and refuses to run against anything but `localhost`. `local:reset` never touches `apps/api/.dev.vars`; you sign up (or seed) again afterwards.

### Inspect local data

While `pnpm dev` runs, open http://localhost:8788/cdn-cgi/local/explorer to browse and edit local D1, KV, R2, Durable Object and Workflow data, and to read traces and logs. Use port 8788 (`cf dev`), not the Vite port. Its machine-readable API is at `/cdn-cgi/local/explorer/api`. (The dev server's `e` and `d` hotkeys don't work under `pnpm dev`, because `concurrently` owns the terminal's input; use the URLs.)

### Debugging

The Worker's inspector listens on port 9229.

- **DevTools**: open http://localhost:9229/json and follow the `devtoolsFrontendUrl` link.
- **VS Code**: with `pnpm dev` running, choose **Attach to Worker** in Run and Debug (`.vscode/launch.json`), or run `pnpm dev` in a JavaScript Debug Terminal and it attaches by itself.

<!-- @feature:evals:begin -->
### LLM evals

`pnpm run eval` runs versioned chat cases (examples to replace with your app's own) against allowlisted Workers AI models through your AI Gateway, using the app's real system prompt, validation and context trimming, and opens in promptfoo's local viewer (`pnpm run eval:view`). It is separate from `pnpm test`, which never calls a model. Evals are **billed** and need a Cloudflare API token in `apps/evals/.env`; `pnpm run eval:judge` (model-graded checks) and `pnpm run eval:redteam` cost more and are opt-in. Details, caching and adding cases: [`apps/evals/README.md`](apps/evals/README.md).
<!-- @feature:evals:end -->

## Project Structure

```
cf-ai-spa/
├── apps/
│   ├── api/                    # Hono backend Worker
│   │   ├── cloudflare.config.ts# Worker config for every mode (production, staging, previews)
│   │   ├── wrangler.config.ts  # Build and dev server settings (assets directory, port)
│   │   ├── config.check.ts     # Typecheck: env.ts matches cloudflare.config.ts
│   │   ├── .dev.vars           # Local-only secrets (gitignored)
│   │   ├── migrations/         # D1 migrations (Better Auth schema)
│   │   └── src/
│   │       ├── index.ts        # App entry, route mounting, DO/Workflow exports
│   │       ├── env.ts          # Typed Cloudflare bindings
│   │       ├── lib/            # Auth/email wiring (bindings, policy, social credentials)
│   │       ├── routes/         # API route handlers
│   │       ├── durable-objects/# Conversation (chat history)
│   │       └── workflows/      # AgentTaskWorkflow
│   ├── evals/                  # promptfoo chat evals (provider, cases, configs)
│   └── web/                    # React SPA
│       └── src/
│           ├── main.tsx        # React entry
│           ├── lib/            # Better Auth client
│           ├── routes/         # File-based routes (chat, sign-in, reset-password)
│           └── styles.css      # Tailwind v4 + shadcn tokens
├── packages/
│   ├── hono-kit/               # Validation, rate limiting, API security and JSON errors
│   ├── auth/                   # Better Auth factory and session middleware
│   ├── ai-chat/                # Streaming chat route, context trimming, history store
│   ├── shared/                 # Zod schemas & types (incl. model allowlist)
│   ├── ui/                     # shadcn/ui components
│   └── tsconfig/               # Shared TS configs
├── biome.json                  # Biome linter/formatter
└── .mcp.json                   # MCP servers for Claude Code
```

## Commands

| Command | Description |
|---------|-------------|
| `pnpm run dev` | Start dev servers (Vite + `cf dev`) |
| `pnpm run dev:containers` | Same, with the sandbox container (needs Docker) |
| `pnpm local:seed` | Create the local dev user (dev server must be running) |
| `pnpm local:reset` | Delete local data and re-apply migrations (stop the dev server first) |
| `pnpm run build` | Build the web app |
| `pnpm run typecheck` | Typecheck all packages |
| `pnpm run lint` | Lint all files with Biome, and check that packages never import from apps |
| `pnpm run lint:fix` | Auto-fix lint issues |
| `pnpm run format` | Format all files |
| `pnpm run test` | Run all tests |
| `pnpm run eval` | Run the chat evals against real, billed Workers AI (`eval:view`, `eval:judge`, `eval:redteam`: see LLM evals) |
| `pnpm run deploy` | Build and deploy production |
| `pnpm run deploy:staging` | Build and deploy staging |
| `pnpm run preview` | Build and preview locally |

## Deployment

### Production checklist (one-time, per environment)

> **Step-by-step commands and verification for all of this are in [`docs/go-live.md`](docs/go-live.md).**

These can't live in the repo. Do each for **production** and **staging**:

1. **Workers Paid plan.** Required for Containers (the code sandbox).
1. **Create resources and replace the placeholder IDs** in `apps/api/cloudflare.config.ts` (see [Create Cloudflare Resources](#create-cloudflare-resources)).
1. **Create the AI Gateways** `cf-ai-spa-production` and `cf-ai-spa-staging` (dashboard → AI → AI Gateway). Without them, chat fails with `Please configure AI Gateway`. On each gateway:
   - Add **spend limits**, scoped per user with the `userId` metadata dimension that every request sends.
   - Add a total daily cap.
   - Turn caching off.
1. **Set the auth secrets**: `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` (see [Auth Model](#auth-model)).
1. **Email (optional, recommended).** Onboard your domain to Email Service (see [`docs/go-live.md`](docs/go-live.md)), then set `EMAIL_FROM` in `cloudflare.config.ts`. This turns on email verification and password reset.
1. **Sign-up policy.** `AUTH_ALLOWED_EMAIL_DOMAINS` is empty, so **sign-up is open to anyone**. Set it to restrict sign-up to specific domains.
1. **Rate limits.** Namespaces `1001`/`1002` (production), `2001`/`2002` (staging) and `3001`/`3002` (previews) must not collide with other Workers in the account.
8. **PR previews** (staging Worker only):
   - Replace `YOUR_SUBDOMAIN` in `BETTER_AUTH_ALLOWED_HOSTS` (`cloudflare.config.ts`) with your workers.dev subdomain.
   - Preview secrets come from `apps/api/preview-secrets.env`, which holds no values: set `PREVIEW_BETTER_AUTH_SECRET` and `PREVIEW_BETTER_AUTH_URL` (the staging URL, the fallback base URL) as build variables of the staging Worker's Workers Builds.
   - Previews use the staging config (`isPreview` in `cloudflare.config.ts`): staging D1 / KV / R2, their own rate limiter namespaces and Durable Objects. Previews don't support Durable Object-managed containers, so the code sandbox answers 503 there.
   - Email/password sign-in works on previews.
   - Social login doesn't work on previews, because OAuth callback URLs must be registered per hostname.

### Environments

| Environment | Worker | Resources | `ENVIRONMENT` var |
|---|---|---|---|
| Local | `cf dev` | Local miniflare simulation (except Workers AI: real and billed) | `development` (from `apps/api/.dev.vars`) |
| Staging | `cf-ai-spa-staging` | `*-staging` D1 / KV / R2 | `staging` |
| Production | `cf-ai-spa` | Top-level D1 / KV / R2 | `production` |

`GET /api/health` returns the `environment`, so you can confirm which deployment you're hitting.

`apps/api/cloudflare.config.ts` builds every environment from one function: no `--mode` is production, `--mode staging` is staging, and anything else is an error. A binding is declared once; per-environment values live in the `production` and `staging` records. Run `pnpm --dir apps/api exec cf deploy --dry-run --mode staging` to check the binding list.

### Manual

```bash
pnpm run deploy           # production (cf deploy)
pnpm run deploy:staging   # staging    (cf deploy --mode staging)
```

### CI/CD (Workers Builds)

Deploys run through [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), Cloudflare's Git integration, so no Cloudflare credentials are stored in GitHub. Each environment is its own Worker connected to the same repo:

1. Run `pnpm run deploy:staging` and `pnpm run deploy` once to create both Workers, then set each one's auth secrets (see [Auth Model](#auth-model)).
2. In the dashboard, connect the GitHub repo to **each** Worker (**Settings → Builds**):

| Setting | `cf-ai-spa-staging` | `cf-ai-spa` |
|---|---|---|
| Branch | `main` | `production` |
| Build command | `pnpm run build` | `pnpm run build` |
| Deploy command | `cd apps/api && pnpm exec cf d1 migrations apply <STAGING_D1_ID> && pnpm exec cf deploy --mode staging` | `cd apps/api && pnpm exec cf d1 migrations apply <D1_ID> && pnpm exec cf deploy` |
| Preview builds | On: `cd apps/api && pnpm exec cf previews deploy --mode staging --secrets-file preview-secrets.env` | Off |

`cf d1 migrations apply` takes the database id (from `cloudflare.config.ts`) and applies to the remote database by default. Durable Object class changes (new, renamed or deleted classes in `worker.exports`) must ship with `cf deploy`, which is what both deploy commands use. Never switch production to a version upload for a release that changes DO classes.

Merges to `main` deploy to staging. Promote to production by fast-forwarding the `production` branch to a tested commit. PR previews use **staging** resources, so they never touch production data.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, tests, build, and a `cf deploy --dry-run` for both environments on PRs and pushes to `main`. It never deploys. Make it a required status check in branch protection.

## Architecture Notes

### Pattern: Edge-hosted CSR SPA with a Colocated Serverless BFF

The app follows an **edge-hosted, client-side-rendered (CSR) SPA with a colocated serverless Backend-for-Frontend (BFF)** pattern:

- **Edge-hosted**: The Vite build output (`apps/web/dist`) is served as static assets from Cloudflare's global network, so the HTML/JS/CSS shell comes from a location close to the user rather than from an origin server.
- **CSR SPA**: The server never renders React. Every non-file, non-API request falls back to `index.html` (`notFoundHandling: "single-page-application"`), and TanStack Router handles routing in the browser.
- **Colocated**: The Hono API (`apps/api`) ships in the same Worker and the same deployment as the SPA. Both share one origin, so there's no CORS setup, the auth session cookie is first-party, and the frontend and backend always deploy at matching versions.
- **Serverless BFF**: The Worker is a thin backend built for this one frontend rather than a general-purpose API. It holds the bindings and secrets (Workers AI, D1, KV, R2), validates requests with the shared Zod schemas, enforces auth, and streams AI responses back. None of this runs in the browser.

```
Browser ──► Cloudflare edge
              ├─ /api/*        ──► Worker (Hono BFF) ──► AI · D1 · KV · R2
              ├─ static files  ──► apps/web/dist assets
              └─ anything else ──► index.html (client-side routing)
```

**Trade-offs:** This setup is cheap and simple to run: one deploy, one origin, no servers, and type sharing through `@cf-ai-spa/shared`. In exchange, the first paint is an empty shell until the JS bundle loads, so there's no SSR/SEO benefit. That fits authenticated, app-like UIs such as a chat interface. If you need server rendering, consider a framework like React Router or TanStack Start on Workers.

### Unified Worker

Both the API and SPA are served from a single Cloudflare Worker. The `runWorkerFirst: ["/api/*"]` setting in `apps/api/cloudflare.config.ts` ensures API routes reach the Hono app instead of being intercepted by the SPA fallback.

### AI Integration

The chat endpoint at `/api/ai/chat` uses TanStack AI with the `@tanstack/ai-cloudflare` adapter:

1. Client sends messages via `useChat` hook with `fetchHttpStream`
2. Worker validates with Zod schemas from `@cf-ai-spa/shared`
3. `createCloudflareText` creates an adapter bound to `env.AI`
4. AI Gateway (`gateway: "default"`) handles caching and rate limiting
5. Response streams back via `toHttpResponse`

### Stateful & Agent Features

| Piece | What it does | API |
|---|---|---|
| `Conversation` Durable Object | Chat history in SQLite, one instance per `userId:conversationId`. The chat page sends a `conversationId` (via `forwardedProps`), and the API saves the user turn and the streamed assistant reply | `GET /api/conversations/:id/messages`, `DELETE /api/conversations/:id` |
| `CodeSandbox` Durable Object + Container | One Linux container per user (Cloudflare-managed `cloudflare/debian-trixie`, Node 24, `lite`, **no Internet**). Runs `node -e <code>` with a 10s timeout and 64KB output cap, and stops after 5 minutes idle | `POST /api/sandbox/exec` `{ code }` |
| `AgentTaskWorkflow` | Durable steps: **generate code** (AI, retried) → **run in sandbox** (not retried, since generated code may have side effects) → **save to conversation**. Task ids are prefixed with the owner's user id, which is used as the ownership check | `POST /api/tasks` `{ prompt, conversationId? }` → `GET /api/tasks/:id` |

All of these require a session. Clients can only pick models in `ALLOWED_MODELS` (`packages/shared`), and send the model and reasoning effort in `forwardedProps`; `CHAT_MODELS` holds each model's label and supported effort levels.

**Previews:** each `cf previews deploy --mode staging` gets its own Durable Object namespaces, but Workflows aren't created per preview. `AGENT_TASK` in a preview runs the **staging** Workflow code, so Workflow changes are first tested for real on staging.

### Auth Model

Auth is handled by [Better Auth](https://better-auth.com), running inside the Worker:

- `/api/auth/*` is served by Better Auth (`apps/api/src/lib/auth.ts`): email/password sign-up and sign-in.
- GitHub and Google sign-in turns on when both a client ID and a client secret are set for the provider.
- Users, accounts and sessions live in D1. The schema is in `apps/api/migrations/`.
- `authMiddleware` checks the session cookie with `auth.api.getSession()` and returns 401 if there's no valid session. It protects `/api/ai/*`.
- The session cookie is `HttpOnly` and first-party, since the SPA and API share an origin. Better Auth rejects cross-origin `POST`s to its endpoints (CSRF protection), using `BETTER_AUTH_URL` as the trusted origin.
- **Sign-up policy:** `AUTH_ALLOWED_EMAIL_DOMAINS` (comma-separated) restricts which email domains can create accounts, for every sign-up path, via a Better Auth database hook. Empty means open sign-up.
- **Email verification and password reset** turn on automatically when `EMAIL_FROM` is set. Emails go through the Email Service `send_email` binding inside `waitUntil`, so response timing doesn't reveal whether an account exists. `/api/auth/providers` tells the SPA which social providers, verification and reset are available, and the sign-in page shows only those.
- **Rate limits:** `AUTH_RATE_LIMITER` allows 10 requests per minute per client IP on sign-in, sign-up and reset. `AI_RATE_LIMITER` allows 20 per minute per user on chat and the other compute endpoints.
- The `/chat` route guard in the SPA only controls what the user sees. The API enforces auth whatever the client does.

**Per-environment secrets:** each environment needs its own `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, because callback URLs and secrets are per-domain:

```bash
cd apps/api
pnpm exec cf workers secrets update BETTER_AUTH_SECRET --worker cf-ai-spa-staging
pnpm exec cf workers secrets update BETTER_AUTH_URL --worker cf-ai-spa-staging   # e.g. https://cf-ai-spa-staging.<subdomain>.workers.dev
pnpm exec cf workers secrets update BETTER_AUTH_SECRET --worker cf-ai-spa         # production
pnpm exec cf workers secrets update BETTER_AUTH_URL --worker cf-ai-spa
```

Each command prompts for the value.

## Adding Features

Claude Code skills are included for common workflows:

- **Add a UI component**: Follow `.claude/skills/add-ui-component/SKILL.md`
- **Add an API route**: Follow `.claude/skills/add-api-route/SKILL.md`
- **Add a Cloudflare binding**: Follow `.claude/skills/add-binding/SKILL.md`

## License

MIT
