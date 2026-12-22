# Chat evals

Offline evals for the chat setup, built on [promptfoo](https://www.promptfoo.dev/). They answer "did this prompt, model or context-budget change make answers better or worse?" without touching the Worker or `pnpm test`.

Every case runs through the same path `/api/ai/chat` uses: the server-owned `CHAT_SYSTEM_PROMPT`, `ChatRequestSchema` validation (allowlisted models, supported reasoning efforts), `fitToBudget()` trimming and the TanStack AI Cloudflare adapter, routed through your AI Gateway. The only difference is REST (account id and token) instead of the Worker's `AI` binding, so it runs in Node.

> **The cases are examples.** This template is a scaffold: the cases in `cases/` show the harness's features (multi-turn history, context trimming, deterministic and model-graded assertions, red teaming) against the demo chat prompt. Replace them with cases for what your app is actually for.

> **Every run calls real, billed Workers AI.** `pnpm test` never does: the eval harness is tested offline with a mocked `fetch`.

## Setup

```bash
cp apps/evals/.env.example apps/evals/.env
```

| Variable | Value |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Your account id |
| `CLOUDFLARE_API_TOKEN` | A token with **Workers AI: Read** and **AI Gateway: Run** (Account permissions) |
| `AI_GATEWAY_ID` | The gateway to route through. Use the **staging** gateway (`cf-ai-spa-staging`), so eval spend never lands on production. Defaults to `default` |

These live in `apps/evals/.env` (gitignored), never in `apps/api/.dev.vars`. The commands stop before any request when a credential is missing. No promptfoo or Braintrust account is needed, and nothing is uploaded: sharing and telemetry are off.

## Commands

| Command | What it does | Cost |
|---|---|---|
| `pnpm eval` | Runs `cases/*.yaml` against each model in `promptfooconfig.yaml` with deterministic assertions only | One reply per case and model |
| `pnpm eval:view` | Opens promptfoo's local results viewer (results are stored on your machine) | Free |
| `pnpm eval:judge` | `pnpm eval` plus the model-graded cases in `cases/judge/` | Adds one judge call per graded assertion |
| `pnpm eval:redteam` | Prompt-injection, jailbreak, prompt-extraction and hijacking probes against the chat setup | Many calls; slowest |

Pass promptfoo flags after `--`, for example `pnpm eval -- --no-cache` or `pnpm eval -- --filter-providers glm`.

**Judge.** `llm-rubric` and `factuality` assertions are graded by a Workers AI model (`glm-5.3`, low effort) through the same provider and gateway, so no OpenAI key is needed. A model grading a model can be wrong: read the reasons, treat scores as a signal.

**Red team.** Attacks are generated and graded by that same Workers AI model, with promptfoo's hosted generation disabled, so no prompt data leaves for a vendor. Local generation is weaker than the hosted one. The probed system prompt is copied into `promptfooconfig.redteam.yaml`; a test fails if it drifts from `CHAT_SYSTEM_PROMPT`.

## Caching

Replies are cached on disk by model, effort, system prompt and messages, so an unchanged case costs nothing on the second run (it shows as cached). Editing the prompt, the cases or the models invalidates only what changed. `--no-cache` bypasses it. Errors are never cached.

## Adding cases and models

Start by replacing the example cases: the harness (provider, configs, caching, CI) stays as it is.

- **Case:** add an entry to `cases/chat.yaml` (`vars.question`, optional `vars.history` as `[{ role, content }]` turns, `assert`). Use `history` to test follow-ups and trimming. Model-graded cases go in `cases/judge/`.
- **Model:** add a provider entry to **both** `promptfooconfig.yaml` and `promptfooconfig.judge.yaml` (a test checks they match). The model must be in `ALLOWED_MODELS`, and its `effort` in its `CHAT_MODELS` levels, or the entry fails with an error naming it. Another test fails when a model leaves the allowlist while still listed here.
- **Assertions:** `assertions/markdown.ts` runs on every case (balanced code fences, consistent table rows).

## Layout

| File | Role |
|---|---|
| `chat-run.ts` | Builds and runs one request with the app's real prompt, validation and trimming (no promptfoo imports, unit-tested) |
| `provider.ts` | promptfoo provider around `chat-run.ts`, with promptfoo's disk cache |
| `check-env.ts` | Fails fast on missing credentials |
| `promptfooconfig*.yaml` | Deterministic, judge and red-team suites |
| `compare.ts` | Turns two result files into the before/after pull request comment |

## Reviewing production traffic

Offline evals use fixed cases. To review real conversations, export chat traces to Braintrust and review them there (see "Review production chat traces" in `docs/go-live.md`). Offline results are not uploaded.

## Vendor note

OpenAI announced in March 2026 that it is acquiring promptfoo and said it stays open source. The cases are plain YAML and the provider is small, so switching tools later is contained.
