# Proposal

## Why

The repository is meant to be forked as a starter, but a fork starts by fighting the template. The name `cf-ai-spa` is hard-coded in about 120 places across `wrangler.jsonc`, package scopes, imports, docs and tests. Optional features (the code sandbox, the agent workflow, email) cannot be removed without editing config in three places (top level, `env.staging`, `env.staging.previews`), `env.ts`, routes, tests and docs. First-run setup (copy `.dev.vars`, generate a secret, apply local migrations) is manual, and the clone carries this repo's own planning state (`openspec/changes`, `.claude` files). Forkers have nobody to ask, so these steps are where adoption is lost.

## What Changes

- Add in-repo customization scripts that work for any entry path (a clone, GitHub's "Use this template", or a future deploy button): `pnpm customize` (rename, feature selection, template-state reset), `pnpm local:setup` (local first-run) and `pnpm local:doctor` (read-only environment checks).
- Add a published `create-*` package so `npm create <name> my-app` (also `pnpm create` and `yarn create`) fetches a pinned template release, runs the customization, installs dependencies and sets up local development. It stays a thin wrapper over the in-repo scripts.
- Make features removable by script: the code sandbox (which also removes agent tasks, because the workflow depends on it), the Email Service integration, and the social-login documentation and variables. A CI job scaffolds feature combinations and runs typecheck and tests on each, so removal cannot silently rot.
- Reset template-only state in a new project: this repo's `openspec/changes`, the template-specific parts of `AGENTS.md`, and local agent settings.
- Every prompt has a flag and a non-interactive mode, so coding agents can drive it. A `--dry-run` prints the full plan and changes nothing.
- **Non-goals (phase 1):** no calls to the Cloudflare account. The CLI does not create D1, KV, R2 or AI Gateways, does not set remote secrets, does not deploy, and does not connect Workers Builds. `doctor` may read `wrangler whoami` but nothing requires a login. Deploy is a separate follow-up change. Seeding a dev user is deferred.

## Capabilities

### New Capabilities
- `starter-scaffolding`: The `create-*` command: fetching a pinned template release, collecting options by prompt or flag, running the customization and local setup, dry-run, non-interactive mode, and the guarantee that it never touches a Cloudflare account.
- `project-rename`: Replacing the template name across configuration, package scopes, imports, tests and docs, with name validation and a post-run check that no template name remains.
- `feature-removal`: Defining the removable features, their dependencies, and removing one so that typecheck and tests still pass.
- `local-setup`: First-run local setup (`.dev.vars` with a generated secret, local migrations) and the read-only `doctor` checks.

### Modified Capabilities
<!-- None. `openspec/specs/` is empty: the capabilities of the in-flight `production-readiness`
     change (including `dev-tooling`) have not been archived yet, so nothing can be modified
     here. Archive that change first, then reconsider whether `dev-tooling` needs a delta. -->

## Impact

- **Code:** new `scripts/customize/` and `scripts/setup/` in the template (TypeScript, run with Node), a feature manifest, and marker comments in `wrangler.jsonc`, `apps/api/src/env.ts` and `apps/api/src/index.ts` that delimit each feature's lines. Small edits to `package.json` scripts.
- **New package:** `create-*` (working name `create-cf-edge-spa`; `npm view` returned E404 for it and three alternatives on 2026-12-01, so the names looked free; confirm before publishing). It lives in this repo and is excluded from what it fetches.
- **CI:** a scaffold matrix job (all features, none, each removed alone) running typecheck and tests, plus a test of the rename and a dry-run check.
- **Docs:** the README gets a short create-command quick start. `docs/go-live.md` is unchanged in this phase.
- **Dependencies:** the package keeps its runtime dependency list minimal and is published with npm provenance, because it runs on strangers' machines.
- **Ordering:** `production-readiness` still has open tasks (section 7) and unarchived specs. This change builds on its current code and does not depend on its remaining tasks.
