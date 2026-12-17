# Proposal

## Why

Local development already works without Docker or a Cloudflare account setup (`local:setup`, `local:doctor`, `pnpm dev`), but several parts of the loop are invisible or rough: local chat silently calls real, billed Workers AI; there is no way to reset or seed local state; and Cloudflare's local inspection and debugging tools (Local Explorer, DevTools, breakpoints) are not documented or wired up. Closing these gaps makes the first hour and every day after it faster, and gives coding agents a way to inspect local state.

## What Changes

- Declare the Workers AI binding as `remote: true` at the top level, in `env.staging` and in `env.staging.previews`, so the remote, billed behaviour is explicit and the "remote not specified" warning goes away. Tests keep `remoteBindings: false`.
- Add `pnpm local:reset`: delete local binding state (`.wrangler/state`), then re-run the existing setup so the schema is rebuilt. It never touches `.dev.vars`.
- Add `pnpm local:seed`: create one well-known development user through the running dev server's real sign-up endpoint. It is idempotent and refuses to run against a non-local origin.
- Make `pnpm dev` and `pnpm dev:containers` stop both servers when either one fails, instead of leaving one orphaned.
- Ship a shared VS Code `launch.json` that attaches to the local Worker's inspector, and un-ignore only that file.
- Document in the README and `AGENTS.md`: that local chat uses real Workers AI (needs `wrangler login`, billed), Local Explorer (press `e`, `/cdn-cgi/local/explorer`, including its agent API), DevTools (`d`), breakpoint debugging, and reset/seed.

Not changing: the Vite proxy and two-process dev model, the deploy pipeline, `wrangler.jsonc` structure beyond the `ai` entries. Migrating to `@cloudflare/vite-plugin` is a separate, spike-first change.

## Capabilities

### New Capabilities
- `local-dev-workflow`: day-to-day local development behaviour beyond first-run setup: explicit remote AI, resetting and seeding local state, dev-process lifecycle, and the documented inspection and debugging tools.

### Modified Capabilities

None. First-run setup and doctor are specified by the in-flight `create-starter-cli` change (`local-setup`); this change adds to the same `scripts/local` folder without altering those requirements.

## Impact

- `wrangler.jsonc` (three `ai` entries), `package.json` (scripts), `scripts/local/` (two new scripts with `node:test` tests, reuse of `command.ts` and `env-file.ts`), `.gitignore`, `.vscode/launch.json`, `README.md`, `AGENTS.md`.
- No new runtime dependencies. No change to Worker code, API behaviour, or deployed bindings.
- Overlaps in folder only with `create-starter-cli`, which is close to done; sequence this change after it lands or rebase on it.
