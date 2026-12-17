# Design

## Context

Local dev is two processes: Vite on :5173 proxying `/api` to `wrangler dev` on :8787 (`package.json` `dev` script via `concurrently`). `scripts/local/` already holds `setup.ts` and `doctor.ts`, built as dependency-injected functions (`CommandRunner`, `say`) with `node:test` tests and helpers in `test-utils.ts`. Tests for the Worker already set `remoteBindings: false` in `apps/api/vitest.config.ts`, with a comment that the `ai` binding otherwise opens a remote proxy, so Workers AI is already remote in practice; only the config does not say so. `.vscode/` is gitignored wholesale. See proposal.md for motivation.

Facts about Cloudflare tooling taken from its docs: Workers AI has no local simulation and `remote: false` is rejected; local data lives in `.wrangler/state`; local binding data can only be populated through Wrangler or app code (the Vite plugin cannot seed); Local Explorer is available at `/cdn-cgi/local/explorer` (key `e`) on Wrangler 4.118+; `wrangler dev` exposes DevTools on `d` and the inspector on port 9229.

## Goals / Non-Goals

**Goals:**
- Make remote AI explicit and documented, without changing test isolation.
- Give developers a one-command reset and a one-command seed that follow the existing `scripts/local` patterns (injectable, tested, no network except to the local server).
- Document and wire up inspection and debugging that Cloudflare already ships.

**Non-Goals:**
- Migrating to `@cloudflare/vite-plugin`. That changes the deploy pipeline (Vite build, `CLOUDFLARE_ENV` for staging, Workers Builds, `run_worker_first` interplay, container image sources) and needs its own spike.
- Seeding Durable Objects, KV, R2 or conversations. Only the auth user, since everything else is created by using the app.
- Fixing the Vite proxy startup race (first request before wrangler listens). It disappears with the plugin migration; a manual refresh is the accepted workaround meanwhile.
- Remote bindings to staging data for D1/KV/R2.

## Decisions

**1. `remote: true` on all three `ai` entries, no code change.**
The docs make this the only valid value and the way to silence the warning. Alternative: leave implicit. Rejected: the cost surprise is the problem. Risk that `wrangler deploy` rejects the field is checked in tasks (typecheck's `BindingsMatchWrangler`, a `wrangler deploy --dry-run`, and the test suite).

**2. Seed through the HTTP sign-up endpoint, not SQL.**
Better Auth owns password hashing and table shape. Writing rows with `d1 execute` would couple the script to its schema and break on plugin upgrades (AGENTS.md notes schema can change per plugin). Cost: the dev server must be running. The origin comes from `BETTER_AUTH_URL` in `.dev.vars`; the request sends an `Origin` header because `csrf()` is on `/api/*`. Treat an "already exists" response as success. Fixed credentials (`dev@example.com`, a documented local-only password) so docs and e2e notes can reference them.

**3. Seed is loopback-only, enforced in code.**
A fixed password must never be created on a deployed Worker. The script parses the origin and allows only `localhost`, `127.0.0.1` and `[::1]`; anything else exits before any request. Alternative: a prompt. Rejected, because scripts and agents run non-interactively.

**4. Reset deletes only `.wrangler/state`, then calls the existing `setup()`.**
Reuses migration and assets-directory logic instead of duplicating it, and cannot touch `.dev.vars`. A `--dry-run` mirrors `setup`'s flag. It does not detect a running dev server (deleting state under a live workerd can corrupt it), so the output and docs say to stop `pnpm dev` first. Alternative: add `--reset` to `setup`. Rejected: that file is owned by the in-flight `create-starter-cli` change and a separate script keeps the two changes independent.

**5. `--kill-others-on-fail` in the `dev` and `dev:containers` scripts.**
`concurrently` already supports it; no dependency or wrapper script. Alternative: a Node supervisor with port wait. Rejected as more code to maintain for a problem the plugin migration removes.

**6. Track `.vscode/launch.json` only.**
Change the ignore to `.vscode/*` plus `!.vscode/launch.json`. The configuration is a single attach to port 9229 per Cloudflare's docs, plus a note that a JavaScript Debug Terminal works with no config. Alternative: document only. Rejected: a shared file is what makes it zero-setup.

**7. Documentation placement.**
README "Development" gets the user-facing steps; `AGENTS.md` gets one short "Local development" paragraph (cost, Local Explorer API for agents, reset/seed) so agents find them. Sandbox-specific lines stay inside existing `@feature:sandbox` markers; nothing here needs a new feature id, and no marker goes on an import/export line.

## Risks / Trade-offs

- [Reset run while dev server is up corrupts state] → output warning, docs, and dry-run first; low impact since it is local data.
- [Seed credentials leak into a shared environment] → loopback-only guard and a scenario/test for it.
- [Sign-up behaviour changes, e.g. email verification enabled] → local `EMAIL_FROM` is empty so verification is off; the script reports the server's status and body on any unexpected response instead of guessing.
- [`remote: true` rejected by a tool in some environment (deploy, previews, scaffold/customize)] → verify in tasks across `wrangler deploy --dry-run` for both envs and the scaffold CI matrix.
- [Overlap with `create-starter-cli` in `scripts/local/` and `package.json`] → sequence after it; no shared files are rewritten, only added.
