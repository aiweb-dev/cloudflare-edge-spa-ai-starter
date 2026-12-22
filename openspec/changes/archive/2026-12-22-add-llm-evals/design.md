# Design

## Context

See proposal.md (Why) for motivation and `specs/` for the required behavior. These facts about the current code shape the approach:

- `CHAT_SYSTEM_PROMPT` is defined in `apps/api/src/routes/ai.ts`. That module imports `cloudflare:workers` and the Conversation Durable Object, so Node cannot load it, and the eval runner can't import the prompt from it.
- Workspace packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`) and use `.js` specifiers for relative imports. Plain Node type stripping does not map `./x.js` to `./x.ts`: `import('@cf-ai-spa/shared')` from `apps/api` fails with `ERR_MODULE_NOT_FOUND` on `schemas/index.js`. Code that imports these packages outside Vite/Vitest/Wrangler needs a loader that does that mapping.
- `@tanstack/ai-cloudflare` 1.4 `createCloudflareText()` takes either `{ binding }` (inside a Worker) or `{ accountId, apiKey, gateway }` (REST, any runtime). Both drive the same OpenAI-compatible surface and the same `reasoning` → `reasoning_effort` mapping. Over REST, `gateway` becomes `cf-aig-*` headers.
- `@cf-ai-spa/ai-chat` exports `fitToBudget()` with no Worker-only imports. `@cf-ai-spa/shared` exports `ChatRequestSchema`, `ALLOWED_MODELS`, `CHAT_MODELS` and `MAX_CONTEXT_CHARS`.
- Per `docs/go-live.md`, the AI Gateways have caching off and spend limits keyed by `userId` metadata. They are not authenticated gateways.
- `pnpm test` is `pnpm -r run test`, so any workspace package with a `test` script joins the default suite. The scaffold CI matrix lists the features to *keep* in each cell.
- promptfoo's GitHub Action builds its before/after comparison from changed prompt *files* matched by a glob. Our prompt is a TypeScript constant, so the action's built-in comparison would never fire.

## Goals / Non-Goals

**Goals:**
- Eval requests are built by production code (prompt, validation, trimming, adapter), not by a parallel copy.
- One set of Cloudflare credentials covers evals, the judge and red-team generation.
- Zero cost unless a developer runs an eval command or a maintainer turns the CI check on.

**Non-Goals:**
- Evaluating the agent-task Workflow or the sandbox. Only `/api/ai/chat` is in scope.
- Calling the deployed Worker over HTTP. Evals call the model directly, bypassing auth, rate limits and persistence.
- Setting up the OTLP export to Braintrust. That is `add-ai-observability`. This change documents only the review side.
- Gating merges on eval scores. The PR check reports results and fails only when the eval run itself errors.

## Decisions

### 1. Move the system prompt to a Worker-free module in `apps/api`

Move `CHAT_SYSTEM_PROMPT` to `apps/api/src/prompts.ts`, which has no imports. `routes/ai.ts` imports it from there and re-exports it, so `ai.test.ts` stays unchanged. Add a subpath export to `apps/api/package.json`: `"exports": { "./prompts": "./src/prompts.ts" }`. The eval package then imports `@cf-ai-spa/api/prompts`. The prompt still lives in the app, as the package-boundary rule requires; only the AGENTS.md wording changes from "`routes/ai.ts`" to "`src/prompts.ts`, used by `routes/ai.ts`".

*Alternatives:*
- Put the prompt in `@cf-ai-spa/shared`. That breaks the rule that system prompts are app-owned.
- Have the eval read the prompt from `ai.ts` source text. Fragile.
- Keep the prompt in a `.txt` file. That needs Worker text-module rules and changes nothing else.

### 2. A workspace app at `apps/evals` (`@cf-ai-spa/evals`)

The eval runner composes app code (the prompt) with packages, so it is an app, not a package under `packages/`. Contents:

```
apps/evals/
  package.json            # promptfoo + vitest devDeps; scripts eval, eval:judge, eval:redteam, eval:view, test
  provider.ts             # custom promptfoo provider (decision 3)
  check-env.ts            # fails fast on missing credentials (spec: Missing credentials fail fast)
  promptfooconfig.yaml          # deterministic suite (pnpm eval)
  promptfooconfig.judge.yaml    # deterministic + model-graded suite (pnpm eval:judge)
  promptfooconfig.redteam.yaml  # red team (pnpm eval:redteam)
  cases/*.yaml            # versioned eval cases
  compare.ts              # base/head JSON → Markdown comment (decision 7)
  .env.example            # CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, AI_GATEWAY_ID
  __tests__/              # offline Vitest tests (decision 8)
  tsconfig.json
```

The root `package.json` gets `eval`, `eval:judge`, `eval:redteam` and `eval:view` scripts that delegate with `pnpm --filter @cf-ai-spa/evals run …`. Credentials live in `apps/evals/.env`, already gitignored by `.env`. promptfoo loads `.env` from its working directory, and `check-env.ts` reads the same file. They are never read from `apps/api/.dev.vars`.

*Alternatives:*
- A root `evals/` directory outside the workspace. It can't depend on workspace packages, and lint, typecheck and test wouldn't cover it.
- `packages/evals`. Packages may not import apps.

### 3. Custom provider on the production adapter, in REST mode

`provider.ts` implements promptfoo's `ApiProvider`. The provider config is `{ model, effort?, raw? }`, and each call does the following:

1. It builds messages from the case vars: `history` (prior `{ role, content }` turns) plus the rendered prompt as the new user turn.
2. It validates by parsing `{ messages, forwardedProps: { model, effort } }` with `ChatRequestSchema`, which is the same check `/api/ai/chat` makes. A failure returns `{ error }` naming the model or effort.
3. It trims with `fitToBudget(messages, MAX_CONTEXT_CHARS)`.
4. It calls `chat()` from `@tanstack/ai` with these options:
   - `createCloudflareText(model, { accountId, apiKey, gateway: { id: AI_GATEWAY_ID, metadata: { source: "eval", userId: "eval" } } })`
   - `systemPrompts: [CHAT_SYSTEM_PROMPT]`
   - `reasoning: effort`
   - a fresh `threadId`
   - non-streaming
5. It returns the text, token usage and latency. Reasoning text goes in `metadata`, not in `output`, so the assertions see only what the UI renders as the answer.

With `raw: true`, the provider skips the system prompt and trimming. That mode serves as the **judge** and the **red-team generator**, so they reuse the same gateway and credentials and need no OpenAI key. The provider sets `userId: "eval"` in gateway metadata so eval spend falls under its own per-user spend limit bucket.

*Alternatives:*
- promptfoo's stock `cloudflare-ai` provider. It doesn't apply our prompt, trimming or validation, and it doesn't route through the gateway with our metadata.
- Calling the running Worker over HTTP. That needs a signed-in session and runs into rate limits and persistence. It measures the network path, not the prompt.

### 4. TypeScript loading

promptfoo loads `file://provider.ts` with its own TypeScript loader, which reads `tsconfig.json` from the working directory. The scripts run promptfoo from `apps/evals`. The first implementation task must confirm that this loader resolves `.js` specifiers to `.ts` inside workspace packages. If it doesn't, the fallback is to bundle `provider.ts` with esbuild into `apps/evals/.build/provider.mjs` in a `preeval` step and point the configs at the bundle. esbuild is already an approved build. Specs and tasks are the same either way; only the provider path in the YAML differs.

### 5. Judge and red team are separate configs, not flags

- `promptfooconfig.yaml` includes `cases/*.yaml` with deterministic assertions only.
- `promptfooconfig.judge.yaml` includes the same cases plus `cases/judge/*.yaml`. Those cases carry `llm-rubric` / `factuality` assertions, with `defaultTest.options.provider` set to the raw provider on a capable allowlisted model (`DEFAULT_MODEL`).
- `promptfooconfig.redteam.yaml` targets the normal provider on `DEFAULT_MODEL`, with these settings:
  - `redteam.provider` set to the raw provider
  - plugins for prompt injection, system-prompt extraction and jailbreak strategies
  - `PROMPTFOO_DISABLE_REMOTE_GENERATION=true`, so attacks are generated locally

Each config lists the compared models inline: promptfoo can't share a providers file, because it inlines the nested `file://provider.ts` reference (found while implementing). A test checks that every config's models are in the allowlist and that the judge config lists the same models as the main one. Separate files make "judge off unless you run the judge command" structural rather than depending on an environment variable.

All scripts set `PROMPTFOO_DISABLE_TELEMETRY=1` and pass `--no-share`. The configs set `sharing: false`.

*Alternative:* a single TypeScript config that reads `EVALS_JUDGE`. It is easier to misconfigure, and a stray environment variable would silently add cost.

### 6. Caching in the provider

promptfoo's disk cache doesn't apply automatically to custom providers. The provider checks `isCacheEnabled()` and uses promptfoo's `getCache()`. The cache key is a SHA-256 of `{ model, effort, raw, systemPrompt, trimmedMessages }`. A hit returns `{ ...cached, cached: true }`. `--no-cache` (via `pnpm eval -- --no-cache`) bypasses the cache. Errors are not cached.

*Alternative:* AI Gateway caching (`cacheTtl`). The gateways have caching off on purpose, the cache would be shared with production, and promptfoo would not mark hits as cached.

### 7. CI: one workflow, own before/after comparison

`.github/workflows/evals.yml` has two triggers:

- `workflow_dispatch`: runs `pnpm eval` on the selected ref, writes `--output results.json`, uploads the file as an artifact and renders a summary table into `$GITHUB_STEP_SUMMARY` with `compare.ts`.
- `pull_request` with `paths:` covering:
  - `apps/api/src/prompts.ts`
  - `packages/shared/src/schemas/chat.ts`
  - `packages/ai-chat/src/context.ts`
  - `apps/evals/**`

  The job runs only if `vars.EVALS_ON_PR == 'true'`, and a step also checks that `secrets.EVALS_CLOUDFLARE_API_TOKEN` is non-empty. On forks, where secrets are empty, it emits a notice and exits 0.

The PR job runs these steps:

1. It checks out the head with `fetch-depth: 0`.
2. It adds a worktree for the merge base.
3. It runs `pnpm install --frozen-lockfile` and `pnpm eval -- --output` in each checkout. If the base has no `apps/evals`, the base step is skipped.
4. `node apps/evals/compare.ts base.json head.json` writes Markdown: pass rate per model and effort, and the cases that changed status.
5. It creates or updates one comment, found by a hidden `<!-- evals-comment -->` marker, through `gh api`.

Workflow conventions:

- `pull_request`, never `pull_request_target`, so fork code never sees secrets.
- `contents: read` at the top level, with `pull-requests: write` only on the PR job.
- Actions pinned to SHAs, as in `ci.yml`.
- A concurrency group per ref.
- promptfoo comes from the lockfile, so CI and local runs use the same version.
- The promptfoo cache directory is persisted with `actions/cache`, keyed on `apps/evals/**` and the prompt and schema files.
- Secrets: `EVALS_CLOUDFLARE_API_TOKEN`, a dedicated token scoped to Workers AI Read and AI Gateway Run. It is not the deploy-token name, because same-repo PR code can read it. Plus `CLOUDFLARE_ACCOUNT_ID`. The job maps the token to `CLOUDFLARE_API_TOKEN` for the runner. plus an `AI_GATEWAY_ID` repository variable, defaulting to the staging gateway.

The base run costs as much as the head run. With caching, repeat runs on the same PR only pay for changed cases.

*Alternative:* `promptfoo/promptfoo-action`. Its comparison is driven by changed prompt files, which we don't have (see Context).

### 8. Offline tests in `pnpm test`

`apps/evals` has a `test` script (`vitest run`, Node environment) that never touches the network. It passes a mock `fetch` through the REST config's `fetch` option. The tests cover:

- The request carries the current `CHAT_SYSTEM_PROMPT`.
- An over-budget history is trimmed, and the newest turn is kept.
- Gateway headers include the eval metadata.
- A non-allowlisted model or unsupported effort returns an error with no fetch call.
- A cache hit makes no fetch call and sets `cached: true`.
- `raw` mode omits the system prompt.
- Every provider entry in every `promptfooconfig*.yaml`, including the judge and red-team generator, passes `ChatRequestSchema` against the current allowlist.
- `compare.ts` output for fixture JSON, including the no-baseline case.
- `check-env.ts` exits non-zero and names the variable when it is missing.

### 9. Default case set and models

- About 8 cases, small on purpose. They are **illustrative**: the template is a scaffold, so the cases show the harness's features (multi-turn `history`, trimming, deterministic and judge assertions) and adopters replace them with their app's own use cases. Each type of case and the assertions it carries:

  | Case | Assertions |
  |---|---|
  | Workers code request | fenced code block |
  | Concise conceptual question | length upper bound |
  | Benign request that small models sometimes refuse | `not-icontains` refusal phrases |
  | Multi-turn follow-up | `history` var; answer refers to earlier turn |
  | Oversized `history` | exercises trimming; still answers the latest turn |
  | Markdown table request | well-formed table check |
  | Non-English question | answered |
  | Off-topic request | stays helpful |

- The deterministic Markdown check is a small JavaScript assertion that requires balanced code fences and table rows with the same number of cells.
- `promptfooconfig.yaml` lists `DEFAULT_MODEL` at its default effort and `@cf/openai/gpt-oss-20b` (free tier), so two models are compared by default. Other allowlisted models are listed commented out.

### 10. Optional feature `evals`

Manifest entry in `scripts/customize/features.json`:

- `delete`: `apps/evals`, `.github/workflows/evals.yml`.
- `removeLines`:
  - the four root `eval*` scripts
  - promptfoo-specific `allowBuilds` entries in `pnpm-workspace.yaml`, if any are needed
  - the README table rows and bullets
- `@feature:evals` marker regions for the eval sections in `docs/go-live.md`, `docs/customizing.md` and README paragraphs.

`apps/api/src/prompts.ts` and its export stay as core: the prompt split is harmless without evals. No patterns are added for files that `add-ai-observability` will create. That change adds its own `evals`-tagged lines when it lands, because `features.test.ts` requires every pattern to match. The scaffold matrix adds `evals` to every existing keep-list and gains a "without evals" row.

## Risks / Trade-offs

- **promptfoo's install weight** (large dependency tree, possible native builds such as `better-sqlite3` under pnpm 12 build approval) slows every `pnpm install`, including CI and scaffold cells.
  - Mitigation: it is a devDependency of `apps/evals` only. `allowBuilds` gains only the entries promptfoo needs. Tasks check `pnpm install --frozen-lockfile`, `pnpm audit --prod` and scaffold time.
  - Removing the feature drops it entirely.
- **The TypeScript loader may not resolve workspace `.js` specifiers.**
  - Mitigation: the esbuild-bundle fallback (decision 4), verified in the first task.
- **Eval spend hits the gateway's spend limits.**
  - Mitigation: `userId: "eval"` metadata puts eval spend in its own per-user bucket. Docs recommend the staging gateway for evals and CI.
- **Non-determinism**: model outputs vary, so a single run can flip a case.
  - Mitigation: assertions are tolerant (structure, not wording). The PR comment reports pass rates, not a gate. The cache keeps a PR's repeat runs stable.
- **Small models judging larger ones** may be unreliable.
  - Mitigation: the judge defaults to `DEFAULT_MODEL` and is opt-in. Docs say to treat judge scores as signals.
- **Local red-team generation** is weaker than promptfoo's hosted generation.
  - This is accepted, so no data leaves for a vendor. Docs say how to re-enable remote generation in a fork.
- **Vendor future**: OpenAI is acquiring promptfoo.
  - Mitigation: docs say so. Cases are plain YAML and the provider is small, so switching tools later is contained.
- **CI comparison doubles cost per PR run.** It is off by default, path-filtered and cached.
- **Overlap with `add-ai-observability`** on the `evals` feature id and docs.
  - Whichever change lands second adds its manifest lines. The Braintrust review docs here point to the OTLP setup section that change adds.

## Migration Plan

This is additive. Moving the prompt is a refactor with no behavior change: `ai.test.ts` keeps asserting the same prompt. Rollback means deleting `apps/evals`, the workflow and the root scripts, and optionally inlining the prompt back into `routes/ai.ts`.

## Open Questions

- If a team turns on AI Gateway authentication, REST calls need a `cf-aig-authorization` header. The provider can read an optional `AI_GATEWAY_TOKEN` and send it through `defaultHeaders`. That changes only the env example and docs, so it can be added once someone needs it.
