# Proposal

## Why

The starter's AI tests are contract tests with Workers AI mocked, so nothing tells a developer whether a prompt change, a new allowlisted model (for example `glm-5.3` against `glm-5.3-flash`) or a context-budget change makes answers better or worse. Cloudflare's own AI Gateway Evaluations and Datasets are deprecated and closed to new accounts, so the template needs its own eval workflow. It should run locally without any account, optionally gate prompt changes in CI, and let real production traffic be reviewed, without ever running real models in `pnpm test`.

## What Changes

The work is split by job: **promptfoo** for offline evals (local and CI), **Braintrust** for online review of production traces.

- **Offline evals with promptfoo**
  - A `pnpm eval` command runs promptfoo locally, outside the Worker and outside `pnpm test`, against Workers AI through the environment's AI Gateway. It needs no promptfoo or Braintrust account.
  - A custom TypeScript provider reuses the app's real inputs: `CHAT_SYSTEM_PROMPT`, `fitToBudget()` with `MAX_CONTEXT_CHARS`, and the `ALLOWED_MODELS` allowlist. Evals then measure what production sends, which promptfoo's stock `cloudflare-ai` provider can't do on its own. Model, and reasoning effort where supported, are test parameters, so allowlisted models can be compared side by side.
  - Test cases live in the repo as versioned promptfoo config.
  - Two kinds of automated scoring:
    - **Deterministic** assertions (fenced code blocks where code is asked for, length bounds, no refusal, valid Markdown) that are free and always run.
    - An **LLM judge** (`llm-rubric` / factuality) with the grader overridden from promptfoo's OpenAI default to a Workers AI model through the gateway. Each run is billed, so it runs only when explicitly enabled.
  - Results open in promptfoo's local viewer, with response caching to keep repeat runs cheap.
  - An optional `pnpm eval:redteam` uses promptfoo red teaming (prompt injection, jailbreaks, system-prompt extraction) against the chat setup.
- **CI (optional)**
  - A manually triggered GitHub Actions workflow runs `pnpm eval`.
  - An opt-in pull-request check runs promptfoo only when prompt, model allowlist or context-budget files change, and posts the before/after comparison. It is off by default because every run is billed.
- **Online review with Braintrust**
  - Production chat traces exported by `add-ai-observability` (Workers Observability, OTLP destination) are reviewed in Braintrust review queues, with online scorers applied to sampled traffic. There is no Braintrust SDK in the Worker or in the eval runner.
  - Offline eval results are not uploaded to Braintrust. History and comparison for offline runs come from promptfoo's viewer and the CI comment.
- **Template**
  - The whole eval setup (promptfoo config, provider, scripts, CI workflows and the Braintrust export docs) is a removable optional feature, `evals`, in `pnpm customize`.

## Capabilities

### New Capabilities
- `llm-evals`: offline eval runs against allowlisted models with the app's real prompt and context budget; versioned test cases; deterministic and LLM-judge scoring; red teaming; cost gating; human and online review of production traces in Braintrust.

### Modified Capabilities
- `ci-cd-pipeline`: adds a manually triggered eval workflow and an opt-in, path-filtered eval check for pull requests. Neither is part of the default PR checks or deploys.

## Impact

- New: an `evals/` directory (location decided in design) with the promptfoo config, custom provider, test cases and red-team config; `pnpm eval` and `pnpm eval:redteam` scripts.
- Dependencies: `promptfoo` as a dev dependency, kept out of the Worker bundle. No Braintrust package.
- Secrets: a Cloudflare API token with Workers AI / AI Gateway access and the account id, in local env and GitHub secrets, never in the Worker's `.dev.vars`. Braintrust credentials are only needed for the OTLP destination, configured in `add-ai-observability`.
- Cost: every eval run calls real, billed Workers AI. The judge and red teaming add more, so both are opt-in, the default test set is small, caching is on, and CI never runs evals by default.
- Vendor note: OpenAI announced it is acquiring promptfoo (March 2026) and promised it stays open source. Docs should mention this so forks can choose.
- Template: a new `evals` entry in `scripts/customize/features.json`, markers and patterns, a scaffold CI matrix cell, docs (`README.md`, `docs/customizing.md`, `docs/go-live.md`).
- Depends on `add-ai-observability` only for the Braintrust online review; offline evals work without it.
