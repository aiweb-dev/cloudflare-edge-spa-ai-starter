# Tasks

## 1. Explicit remote Workers AI

- [x] 1.1 Set `"remote": true` on the `ai` binding at the top level, `env.staging` and `env.staging.previews` in `wrangler.jsonc`; verify `pnpm typecheck` passes (including `BindingsMatchWrangler`) and `pnpm exec wrangler deploy --dry-run --env=""` and `--env staging` both succeed
- [x] 1.2 Verify `pnpm test` passes with no Cloudflare login (e.g. with `CLOUDFLARE_API_TOKEN` unset and no `wrangler login`), confirming `remoteBindings: false` still isolates tests
- [x] 1.3 Run the scaffold/customize tests (`pnpm test`, root scripts) and confirm no pattern or marker broke; if the scaffold CI matrix script checks `ai` entries, verify it still passes

## 2. Reset and seed scripts

- [x] 2.1 Add `scripts/local/reset.ts` (injectable like `setup.ts`): removes `.wrangler/state`, supports `--dry-run` and `--dir`, then calls `setup()`; verify with `node:test` cases for: state removed and setup invoked, `.dev.vars` unchanged, dry run deletes nothing
- [x] 2.2 Add `scripts/local/seed.ts`: reads `BETTER_AUTH_URL` from `.dev.vars`, refuses non-loopback origins before any request, POSTs the dev user to `/api/auth/sign-up/email` with an `Origin` header, treats "already exists" as success, and exits non-zero with a "start pnpm dev first" message when the server is unreachable; verify with `node:test` cases using an injected fetch for first run, second run, unreachable server, and remote-origin refusal
- [x] 2.3 Confirm against a real run that the sign-up response for a duplicate email is the one the script treats as "already exists" (start `pnpm dev`, run seed twice) and adjust the matcher if not
- [x] 2.4 Add `local:reset` and `local:seed` to the root `package.json` scripts; verify `pnpm local:reset --dry-run` and `pnpm local:seed` run, and `pnpm exec tsc -p scripts/tsconfig.json` and `pnpm lint` pass

## 3. Dev process lifecycle and debugger config

- [x] 3.1 Add `--kill-others-on-fail` to the `dev` and `dev:containers` scripts; verify that when the API process is made to fail (e.g. run with a port already in use) the web server stops and the command exits non-zero
- [x] 3.2 Add `.vscode/launch.json` (attach to the Worker inspector on 9229) and change `.gitignore` to `.vscode/*` with `!.vscode/launch.json`; verify `git status` shows only `launch.json` as new and a scratch `.vscode/settings.json` stays ignored
- [ ] 3.3 Verify the attach configuration manually: with `pnpm dev` running, attach and hit a breakpoint in an API route (record the result in the PR description)

## 4. Documentation

- [x] 4.1 Update the README Development section: remote AI cost and `wrangler login` requirement, `local:reset` / `local:seed` with the seed credentials, Local Explorer (`/cdn-cgi/local/explorer`), DevTools (inspector link), and the shared debugger configuration; verify every documented command runs as written
- [x] 4.2 Add a short "Local development" paragraph to `AGENTS.md` (remote AI is billed, Local Explorer API at `/cdn-cgi/local/explorer/api` for agents, reset/seed, stop `pnpm dev` before reset); verify `pnpm lint` and the customize tests still pass with the README/AGENTS markers intact
- [x] 4.3 Update the local-development row/section of `docs/go-live.md` or README environment table only if it contradicts the new behaviour; verify with a grep for "simulation" and "local" claims about AI

## 5. Integration check

- [x] 5.1 From a clean checkout state: `pnpm install`, `pnpm local:setup`, `pnpm dev`, `pnpm local:seed`, sign in with the seed user, open Local Explorer, run `pnpm local:reset` after stopping dev, and confirm the user is gone; then run `pnpm lint`, `pnpm typecheck` and `pnpm test` and confirm all pass

## Workflow follow-up

- Land `create-starter-cli` first, or rebase this change on it, since both add files under `scripts/local/`.
- Archive this change after review.
- Follow-up change (not part of this one): spike `@cloudflare/vite-plugin` for a single-process dev loop, covering staging builds, Workers Builds, `run_worker_first` assets behaviour and the sandbox container image source.
