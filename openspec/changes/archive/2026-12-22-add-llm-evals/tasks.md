# Tasks

## 1. Prompt module and eval package scaffold

- [x] 1.1 Move `CHAT_SYSTEM_PROMPT` to `apps/api/src/prompts.ts` (no imports). Import and re-export it from `routes/ai.ts`. Add `"exports": { "./prompts": "./src/prompts.ts" }` to `apps/api/package.json`. Update the wording in `AGENTS.md` and `packages/ai-chat/AGENTS.md`. Verify `pnpm --filter @cf-ai-spa/api run typecheck` and `pnpm --filter @cf-ai-spa/api run test` pass with `ai.test.ts` unchanged.
- [x] 1.2 Create the `apps/evals` workspace package (`@cf-ai-spa/evals`). It needs `package.json` with workspace deps on `@cf-ai-spa/api`, `@cf-ai-spa/shared`, `@cf-ai-spa/ai-chat`, `@tanstack/ai` and `@tanstack/ai-cloudflare`, plus devDeps `promptfoo` (pinned) and `vitest`. Also add `tsconfig.json` and `.env.example` (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `AI_GATEWAY_ID`). Add any `allowBuilds` entries promptfoo needs to `pnpm-workspace.yaml`. Verify these pass: `pnpm install` then `pnpm install --frozen-lockfile`, `pnpm audit --prod --audit-level high`, and `pnpm --filter @cf-ai-spa/evals exec promptfoo --version`.
- [x] 1.3 Spike decision 4: write a minimal `provider.ts` that imports `@cf-ai-spa/shared`, `@cf-ai-spa/ai-chat` and `@cf-ai-spa/api/prompts` and returns the prompt length. Run it with an `echo`-style promptfoo config from `apps/evals`. If promptfoo's loader fails on the workspace `.js` specifiers, add the esbuild `preeval` bundle step to `.build/provider.mjs` instead, and gitignore `.build/`. Record the outcome in a comment at the top of the configs. Verify the spike prints the expected length with no network calls.

## 2. Provider, credential check and offline tests

- [x] 2.1 Implement `check-env.ts`. It loads `apps/evals/.env`. When `CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_API_TOKEN` is missing, it exits non-zero and names the variable and `apps/evals/.env`. It never reads `apps/api/.dev.vars`. Verify with a Vitest test that runs it in a child process with an empty env.
- [x] 2.2 Implement `provider.ts` per design decision 3:
  - Messages come from the `history` var plus the prompt.
  - Validation uses `ChatRequestSchema` with `forwardedProps: { model, effort }`.
  - History is trimmed with `fitToBudget(…, MAX_CONTEXT_CHARS)`.
  - The model call is `chat()` over `createCloudflareText` in REST mode, with gateway metadata `{ source: "eval", userId: "eval" }`.
  - It supports `raw` mode, returns text, token usage and latency, and puts reasoning in `metadata`.

  Verify with Vitest tests that inject a mock `fetch` and assert each of these:
  - the system prompt is the current `CHAT_SYSTEM_PROMPT`
  - over-budget history is trimmed and the newest turn is kept
  - the effort is sent as `reasoning_effort`
  - the eval metadata is in the gateway headers
  - `raw` mode sends no system prompt
  - a non-allowlisted model or unsupported effort returns an error with zero fetch calls
- [x] 2.3 Add response caching to the provider (decision 6): promptfoo `getCache()` keyed by a SHA-256 of model, effort, raw, system prompt and trimmed messages, honoring `isCacheEnabled()`, and never caching errors. Verify with Vitest tests:
  - a second identical call makes no fetch and returns `cached: true`
  - a changed system prompt or message misses the cache
  - disabled caching always fetches
- [x] 2.4 Wire `apps/evals` `test` (`vitest run`, Node environment) and `typecheck` scripts so `pnpm -r run test` and `pnpm typecheck` include them. Verify `pnpm run test` passes with no Cloudflare credentials set and the network unavailable to the eval tests.

## 3. Eval suite and commands

- [x] 3.1 List `DEFAULT_MODEL` at its default effort and `@cf/openai/gpt-oss-20b`, labeled, inline in `promptfooconfig.yaml` (promptfoo can't share a providers file), with the other allowlisted models commented out. Add a Vitest test that parses every `promptfooconfig*.yaml` (so the judge and red-team entries are covered once they exist) and checks every model and effort against `ChatRequestSchema`. Verify the test fails when a model id is changed to one outside the allowlist.
- [x] 3.2 Add `cases/*.yaml` with the ~8 default cases from decision 9, using deterministic assertions only: fenced code block, length bounds, refusal phrases, multi-turn `history`, oversized `history`, and a JavaScript Markdown-validity assertion for balanced fences and consistent table rows. Add a Vitest test for the Markdown assertion function using passing and failing fixtures.
- [x] 3.3 Add `promptfooconfig.yaml` (the models inline, the cases, `sharing: false`). Add the package scripts `eval` (`node check-env.ts && PROMPTFOO_DISABLE_TELEMETRY=1 promptfoo eval -c promptfooconfig.yaml --no-share`) and `eval:view`, plus root scripts `eval` and `eval:view` that delegate with `pnpm --dir apps/evals run …` (`--filter` loses promptfoo's exit code). The cases are illustrative (adopters replace them with their app's use cases), so verification is offline: `promptfoo validate` passes, `pnpm eval` without credentials stops before any request, and a probe provider confirms promptfoo hands every case its `history` and loads `apps/evals/.env`. No billed run is required.
- [x] 3.4 Add `cases/judge/*.yaml` (example `llm-rubric` and `factuality` cases) and `promptfooconfig.judge.yaml`. It includes the deterministic cases and the judge cases, with `defaultTest.options.provider` set to the raw provider on `DEFAULT_MODEL`. Add the `eval:judge` package and root scripts. Verify offline: the config validates; tests show the default config has no model-graded assertions, the judge uses the raw provider (no OpenAI key), and raw mode passes promptfoo's grader message array through.
- [x] 3.5 Add `promptfooconfig.redteam.yaml` (decision 5): the target is the normal provider on `DEFAULT_MODEL`, and `redteam.provider` is the raw provider. Include prompt-injection, system-prompt-extraction and jailbreak plugins and strategies at a small `numTests`. Add the `eval:redteam` script, which sets `PROMPTFOO_DISABLE_REMOTE_GENERATION=true` and `PROMPTFOO_DISABLE_TELEMETRY=1`. Verify offline that the config validates with `promptfoo validate` and that tests check the probed system prompt matches `CHAT_SYSTEM_PROMPT` and generation uses the raw provider.
- [x] 3.6 Write `apps/evals/README.md` and a README section, inside `@feature:evals` markers, covering:
  - setup: `.env` and the token permissions (Workers AI Read, AI Gateway Run)
  - each command and what it costs
  - recommending the staging gateway
  - caching and `--no-cache`
  - the results viewer
  - adding cases and models
  - that `pnpm test` never calls models
  - the promptfoo/OpenAI acquisition note

  Verify that every documented command runs as written: credential-free commands run, and billed ones are checked by name against `package.json`.

## 4. CI workflow

- [x] 4.1 Implement `compare.ts`. It reads promptfoo JSON output for base (optional) and head, and writes Markdown: pass rate per provider label, the cases whose status changed, the hidden `<!-- evals-comment -->` marker, and a "no baseline" note when base is missing. Verify with Vitest fixture tests for normal and no-baseline output.
- [x] 4.2 Add `.github/workflows/evals.yml` per decision 7. It covers:
  - Triggers: `workflow_dispatch`, which writes the job summary and uploads `results.json`; and `pull_request` with the path filter.
  - Gating: the job runs only if `vars.EVALS_ON_PR == 'true'`; when the secret is empty (forks), a notice is emitted and the job skips.
  - Base and head: a merge-base worktree, with the base run skipped when it has no `apps/evals`.
  - The comment: one comment is created or updated through `gh api` by its marker.
  - Conventions: SHA-pinned actions, `contents: read` at the top level, `pull-requests: write` on the PR job only, a concurrency group, and `actions/cache` for the promptfoo cache.

  Verify that `pnpm run lint` passes and that `actionlint`, if available, reports nothing. Check the YAML: no `push`, `schedule` or `pull_request_target` trigger, and the PR job has the `vars` condition.
- [x] 4.3 Confirm `ci.yml` is unchanged and needs no eval secrets. Document the eval workflow in `docs/go-live.md` (an optional section in `@feature:evals` markers): the `EVALS_CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` secrets, the `AI_GATEWAY_ID` and `EVALS_ON_PR` variables, cost, and fork behavior. Verify the section's variable and secret names match `evals.yml`.

## 5. Online review docs (Braintrust)

- [x] 5.1 Add a `docs/go-live.md` section, inside `@feature:evals` markers, on reviewing production chat traces in Braintrust:
  - review queues for people
  - online scorers on sampled traffic
  - the prerequisite: the OTLP export from `add-ai-observability` (link to its section once it exists, otherwise name the change)
  - no Braintrust SDK or key in the Worker or `apps/evals`
  - offline eval results are not uploaded

  Verify with `git grep -i braintrust -- apps packages pnpm-lock.yaml` that no Braintrust dependency or code exists.

## 6. Optional `evals` feature

- [x] 6.1 Add the `evals` entry to `scripts/customize/features.json`:
  - title and description
  - `delete`: `apps/evals` and `.github/workflows/evals.yml`
  - `removeLines`: the root `eval*` scripts, promptfoo `allowBuilds` lines and README table rows
  - marker regions in `README.md`, `docs/go-live.md` and `docs/customizing.md` (add a feature bullet to its feature list)

  Don't add patterns for files from `add-ai-observability`. Verify `node --test scripts/customize/features.test.ts` passes, since every pattern must match.
- [x] 6.2 Update `.github/workflows/scaffold.yml`: add `evals` to every existing keep-list and add a `without evals` row. Verify locally with `scripts/ci/scaffold-check.sh` for `all` and for the without-evals keep-list. Both must pass lint, typecheck, tests, build and dry-runs. In the without-evals project, `git grep -n "promptfoo\|pnpm eval"` must find nothing.

## 7. Integration checks

- [x] 7.1 Run `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build` and both `cf deploy --dry-run` modes from the repo root. Verify all pass and that the Worker bundle contains no promptfoo or eval code (search the dry-run output or bundle for `promptfoo`).
- [x] 7.2 Run `node_modules/.bin/openspec validate add-llm-evals --strict` and verify it passes.

## Workflow follow-up

- When `add-ai-observability` lands, add its `evals`-tagged manifest lines and link the Braintrust review section to its OTLP setup section.
- Archive the change after review.
