# Design

## Context

The template is a pnpm monorepo that deploys as one Worker (see `AGENTS.md` and `wrangler.jsonc`). Three facts shape this design:

- The template name appears as the single literal `cf-ai-spa`, and every derived name contains it (`cf-ai-spa-db`, `cf-ai-spa-staging-agent-task`, `@cf-ai-spa/web`). A plain textual substitution therefore covers the rename.
- Optional features are woven through the same few files: `wrangler.jsonc` (the same binding is declared in three blocks), `apps/api/src/env.ts`, `apps/api/src/index.ts`, `apps/api/src/lib/auth.ts`, routes, tests, `packages/shared`, `README.md`, `docs/go-live.md` and `AGENTS.md`. The sandbox (`CodeSandbox` Durable Object, container, `/api/sandbox`) is a dependency of the agent workflow (`AgentTaskWorkflow`, `/api/tasks`). Email and social login are already toggled at runtime by variables, but their typed variables, bindings and docs still exist.
- `wrangler.jsonc` is JSONC with comments, `env.ts` carries a compile-time check against the generated Wrangler types, and CI runs `wrangler deploy --dry-run` for both environments. These checks are what make a removal verifiable.

See proposal.md for motivation and scope, and the four specs for required behavior. This document covers how the pieces fit.

## Goals / Non-Goals

**Goals:**
- One implementation of "customize a fresh copy of the template" that works however the copy arrived (the create command, a clone, GitHub's "Use this template").
- Feature removal that cannot rot silently: every supported combination is built and tested in CI.
- A create command that is safe to run on a stranger's machine: few dependencies, no account access, a full dry run.

**Non-Goals:**
- Any Cloudflare account interaction (phase 2).
- Windows support beyond best effort. CI covers Linux and macOS only.
- A general-purpose template engine. Only this template's features are supported.
- Updating an already-created project when the template changes.

## Decisions

**1. The logic lives in the template as scripts; the `create-*` package is a thin wrapper.**
- The scripts are `scripts/customize` (rename, features, reset) and `scripts/local` (setup and doctor), exposed as `pnpm customize`, `pnpm local:setup` and `pnpm local:doctor`. The `local:` prefix is deliberate: `pnpm setup` and `pnpm doctor` are pnpm built-ins that take precedence over package scripts of the same name (and `pnpm setup` edits the user's shell profile).
- The wrapper downloads the template, runs the template's own `customize`, then `pnpm install`, `local:setup` and the formatter. `customize` deletes itself once it has run; `local:setup` and `local:doctor` stay.
- Alternatives considered: (a) put everything in the published package. Rejected because forkers who clone or use GitHub's template button would get nothing, and the package would drift from the template it describes. (b) Rely on Cloudflare's `npm create cloudflare --template`. It clones and installs but runs no custom logic, and its documented minimum layout (`src/` next to `wrangler.jsonc`) does not match ours. I haven't verified whether that layout is enforced.
- A guard makes `customize` refuse to run in a checkout whose `origin` is the template repository: it renames files, deletes planning state and removes itself, so it must never run on the source.

**2. Scripts are TypeScript, run directly by Node's built-in type stripping, with no build step and no runner dependency.**
- They must run before dependencies are installed, so a runner such as `tsx` is not an option. Node 24 strips types natively, so `node scripts/customize/index.ts` works on a fresh clone.
- The repo's minimum Node moves from `>=22` to `>=24` (the Node 24 LTS line, which `.node-version` and CI already use). A stricter patch minimum is not needed: type stripping is on by default across Node 24. Pinning a specific patch would also lock out anyone on an earlier 24.x. `engines` and the documented requirement change together, and `pnpm-workspace.yaml` sets `engineStrict: true` (pnpm 12 ignores `engine-strict` in `.npmrc`) so a cloner on an older Node gets a clear message at `pnpm install`, before any script runs.
- Scripts use only erasable TypeScript syntax (no `enum`, namespaces or constructor parameter properties). The `erasableSyntaxOnly` compiler option enforces this. Relative imports between scripts use `.ts` extensions (with `allowImportingTsExtensions` and `noEmit`), which is the one place they differ from the `.js` convention used in the rest of the repo.
- `tsc --noEmit` over `scripts/` runs in `pnpm typecheck`.
- Prompts use `node:readline/promises` and flags use `node:util` `parseArgs`. No prompt library.
- The published `create-*` package is the exception to "no build step": it is compiled to plain JavaScript at publish time, because it runs through `npx` on whatever Node the developer has. Its first action is to check the Node version and print a clear message, so it must itself load on older Node versions (a conservative compile target and no newer syntax before that check).
- Alternatives considered: (a) plain `.mjs` with JSDoc types, which would keep supporting Node 22.0 to 22.17 but is clumsier to write and read than TypeScript, in a repo that is TypeScript everywhere else. (b) A `tsx` or `jiti` dev dependency, which needs an install before the scripts can run and conflicts with running `customize` before the first install.

**3. Every file or process side effect goes through a plan.**
- The scripts build an in-memory overlay of file operations (write, delete) plus an ordered list of commands, and then either print it (`--dry-run`) or apply it. Later steps (features after reset, rename after features) read through the overlay, so each sees the result of the previous one without anything touching the disk.
- This is what makes the dry-run specs true by construction and lets tests assert the plan without touching the disk.
- The create command's own dry run asks the template's scripts for their plan, which needs the template on disk, so it unpacks the template into a temporary directory outside the project, runs `customize --dry-run` there and deletes the directory. The target directory is never created. The spec says this explicitly.
- Alternative considered: apply as we go with `if (!dryRun)` guards. Rejected because one forgotten guard breaks the guarantee silently.

**4. Features are removed with a manifest, region markers, line patterns and replacements, not codemods or runtime flags.**
- `scripts/customize/features.json` lists each feature: its dependencies, files to delete, single lines to drop (`removeLines`, by regular expression) and in-line edits (`replacements`).
- Multi-line regions are delimited by comment lines in the files themselves: `// @feature:sandbox:begin` / `// @feature:sandbox:end` in `.jsonc`, `.ts` and `.tsx` (as a JSX comment), `<!-- ... -->` in Markdown, `#` in dotenv. Markers nest. The same id appears wherever the feature appears, including in each of the three `wrangler.jsonc` blocks. Marker lines are stripped from every new project, whichever features are kept.
- **A marker never sits on or inside an `import` or `export` statement.** Biome's `organizeImports` sorts those and carries a comment with the statement it precedes, which separates a marker from its partner (found by running it). Those lines, single Markdown table rows (an HTML comment between rows would break the table) and single-line bullets are removed with `removeLines`; a name inside a shared line (one import specifier, one clause of a sentence) with `replacements`. A reserved id, `template`, marks text that only makes sense in the template repository (contributor notes, the README quick start) and is removed from every new project.
- Removal never parses JSONC, so comments and formatting survive. After a cut, a trailing comma left before a closing bracket is removed. Biome then normalizes formatting (`pnpm lint:fix`, run by the create command and the CI cells).
- Tests guard the conventions: markers are balanced, every id is in the manifest and every manifest feature is marked; every `removeLines` pattern, `replacements` pattern and deleted path still matches something; no marker touches an import or export; no marker survives a removal; and the documentation lists exactly the manifest's features.
- Two code changes made features removable without a stub: the social-login credentials became a small table (so the code that reads it needs no feature-specific parameter), and the sandbox and agent-task schemas and tests were split into per-feature files.
- The SPA is not edited for social login or for the email capabilities, because it renders what `/api/auth/providers` reports. Removing the feature makes the server report none. The password-reset page and its link are removed with email, since they would be dead.
- Alternatives considered: (a) AST codemods (ts-morph). Heavy, and the biggest edits are in JSONC and Markdown, where an AST helps little. (b) Gating features with runtime flags only. That leaves the Container, Durable Object and Workflow bindings in the config. A Free-plan fork would still fail to deploy them, which is the problem we want to remove. (c) Keeping separate template variants per combination. Multiplies maintenance.

**5. Rename is one literal substitution plus a verification scan.**
- Replace `cf-ai-spa` with the new name across text files, skipping `node_modules`, `.git`, `dist`, `.wrangler` and the lockfile. Then regenerate the lockfile with `pnpm install`, because workspace scopes appear in it.
- A scan for the old name must find nothing. It fails the run otherwise.
- Name validation uses the strictest limit among the derived names (Worker, Workflow, container and bucket names have different maxima), so a name that passes is valid everywhere. The exact limit is set in the tasks, once checked against current Cloudflare docs.
- Alternative considered: per-file structured edits of JSON and TypeScript. More precise, but the substitution is safe here because the name is a single unusual token.
- Branded text that does not use the hyphenated token (page title, README heading) is found by an audit task and given its own placeholder.

**6. Template state is reset by deleting known paths, with OpenSpec kept by default.**
- Removed: `openspec/changes/*` (including `archive/`, leaving a `.gitkeep`), local agent settings, `.playwright-mcp`, the `create-*` package directory, the customize tooling and its docs, the scaffold and release workflows, and `CONTRIBUTING.md`.
- `git init` runs, without a commit (so no git identity is needed), only when the project has no `.git`. An existing repository is never replaced: in a copy made with "Use this template" the history is the user's own. The create command downloads an archive, which has no history, so it always starts a fresh repository.
- Kept by default: the OpenSpec workflow files (`openspec/config.yaml`, `.claude/commands/opsx`, `.claude/skills/openspec-*`). A `--no-openspec` flag removes them too, because forkers may not use that workflow.
- `AGENTS.md` and the README go through the same markers and rename as the rest, so they stay accurate for the features kept.

**7. A CI matrix scaffolds the template and runs the real checks on each combination.**
- Combinations: all features, no features, and each feature removed alone (six cells). `scripts/ci/scaffold-check.sh` copies the checkout (tracked files plus new files that are not ignored), runs the same scaffold as `npm create`, checks that the template name is gone, installs, formats, lints, typechecks, tests, builds and dry-runs both Worker bundles. The workflow calls that script, so a failing cell reproduces locally with one command.
- This turns "remaining project stays green" in the feature-removal spec into a gate.
- The test step retries once. On a cold or busy machine the first `apps/api` test file times out (5 s) although it passes alone, also on an unmodified checkout; a real failure fails twice. Raising `testTimeout` in `apps/api/vitest.config.ts` is the alternative and is left to the maintainer.
- Cost: six installs per run, in parallel, with the pnpm cache.

**8. Package layout, publishing and the pinned template.**
- The package lives in `packages/create-cf-edge-spa/` and is a workspace member. The reset step deletes any `packages/create-*` directory, so it never ships in a project.
- It has no runtime dependencies. It carries a small tar reader for the gzipped archives GitHub serves (regular files and directories, pax and GNU long names, and it refuses links, devices and any path that would leave the target), which keeps `npm create` free of install-time dependencies to trust.
- Its version equals the template release tag: a released package fetches `v<version>`, so a given version always creates the same project. `scripts/ci/release-check.ts` refuses a tag that differs from the version and the `0.0.0` development placeholder. `--ref` and `--template-dir` override the source.
- The bin file starts with `#!/usr/bin/env node` (npm runs it directly; found by running the packed package) and checks the Node version before it loads anything else.
- Publishing uses npm provenance through trusted publishing: the release workflow has `id-token: write` and no token. It is the only workflow allowed more than `contents: read`, and a test enforces that.
- Working package name: `create-cf-edge-spa` (E404 on npm on 2026-12-01, along with three alternatives). Confirming the final name is the maintainer's decision.
- Alternative considered: bundle the template inside the package. Rejected because it doubles the source of truth and forces a package release for every template fix.

**9. Prerequisites are checked, not installed.**
- Node version and pnpm are verified up front. A missing pnpm stops the run with instructions (Corepack, or a global install).
- Installing global tools from a create command is the kind of side effect people do not expect from `npm create`.

**10. First-run setup creates what `wrangler dev` needs, and nothing in the account.**
- `local:setup` writes `.dev.vars` (mode 0600, generated secret, never overwritten), creates the assets directory named in `wrangler.jsonc` (`apps/web/dist` is build output, gitignored, and `wrangler dev` refuses to start without it; found by running a created project), and applies the local D1 migrations. `local:doctor` checks all of it, read-only, and exits non-zero only for required checks.
- Static scans in the tests keep both the create command and the customize scripts free of Cloudflare API hosts, credential variables and account-affecting wrangler commands, and an end-to-end test runs with an empty home directory and every Cloudflare host refused.

## Risks / Trade-offs

- [Marker comments clutter the source and are easy to delete by accident] → The balance test and CI matrix fail loudly; markers are short and documented in `AGENTS.md`.
- [A feature is added later without markers, so removal leaves it half-present] → Add a contributor checklist item and a PR template line; the matrix catches dangling references because typecheck fails.
- [Rename false positives or misses, for example the old name inside a vendored third-party string] → The verification scan lists leftovers; only text files are edited; the name token is unusual.
- [Supply chain: the package runs on developers' machines] → Minimal dependencies, provenance, no postinstall script in the package, no network access except the template download.
- [The matrix slows CI] → Cache, parallelism, and path filters if needed.
- [Template and package drift] → The version-equals-tag rule and a release check that the tag exists before publish.
- [GitHub archive downloads are rate limited or unavailable] → Clear error naming the source; a flag to use a local directory; no partial project left behind.
- [Raising `engines` to `>=24` excludes forkers on Node 22] → Node 24 is the LTS line and what CI uses; `engineStrict` plus the wrapper's version check turn the failure into an actionable message. Revisit only if real demand appears.
- [Windows line endings or path separators break marker handling] → Best effort only (non-goal); markers are matched per line with either line ending.

## Migration Plan

There are no existing users of this tooling, so there is nothing to migrate.

1. Land the in-repo scripts and markers (usable immediately by anyone who clones the repo).
2. Land the CI matrix, which proves the scripts.
3. Land the package, tested against the local template directory.
4. Cut the first release tag, publish with provenance, then update the README quick start.

Rollback: deprecate or unpublish a bad package version and re-tag. The in-repo scripts have no external effects, so they can be fixed forward on `main`.

## Open Questions

- Whether `pnpm customize` should also be re-runnable after a project has diverged, or stay one-shot (current plan: one-shot).
- How much Windows support to promise in the README once Linux and macOS are green.
- Whether phase 2 (deploy) extends this same package or ships as a second command. This does not affect phase 1.
