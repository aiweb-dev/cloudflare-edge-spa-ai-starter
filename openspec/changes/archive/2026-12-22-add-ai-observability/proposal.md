# Proposal

## Why

Every `/api/*` request now emits one evlog wide event, but for AI traffic that event stops at the edge of the model call: it records `POST /api/ai/chat 200 14.2s` and nothing about the model, tokens, finish reason, time to first token, reasoning time or how much history `fitToBudget()` trimmed. The streamed reply also finishes after the handler returns, so the request event is emitted before the model is done. Cost and quality questions ("which user burns tokens", "why was this reply blank", "is the flash model faster") can't be answered from logs today. The evals change (`add-llm-evals`) also needs production traces in Braintrust for human review.

## What Changes

- `@cf-ai-spa/ai-chat`: `createChatRoutes()` accepts TanStack AI `ChatMiddleware` (for example an `middleware?: (c) => ChatMiddleware[]` option), so an app can observe a chat run without the package knowing about evlog, the app's `Env` or any vendor. The package stays generic (package boundary rules).
- `apps/api`: a chat middleware that records each run's model, reasoning effort, token usage, finish reason, duration, time to first token, conversation id and the number of turns trimmed, plus aborts and errors with structured evlog errors.
- Run telemetry that outlives the response is emitted from a separate request-scoped logger registered with `ctx.waitUntil()` and linked to the request event by `_parentRequestId`, following the Workers pattern in `apps/api/AGENTS.md`. The global drain is configured with `initWorkersLogger` so that logger is not lost.
- The agent-task Workflow emits one event per step (generate, execute, append) with the same AI fields.
- Workers Observability exports traces to Braintrust through an OTLP destination, configured per environment. This is configuration only, with no Braintrust SDK in the Worker, and it is off unless the destination is set up (documented in `docs/go-live.md`).
- Prompts and completions are not logged by default. Content capture is opt-in per environment and passes through redaction.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `observability`: adds requirements for AI run telemetry (per-run model, usage, timing and outcome fields), telemetry for streams that outlive the response, per-step Workflow events, a privacy default (no prompt or completion content) and optional OTLP trace export. The capability is introduced by the in-flight `production-readiness` change; this change only ADDs requirements, so it merges in either order.

## Impact

- Code: `packages/ai-chat/src/routes.ts` and `types.ts` (new option, tests), `apps/api/src/routes/ai.ts`, `apps/api/src/evlog.ts`, `apps/api/src/workflows/agent-task.ts`, possibly `apps/api/src/index.ts` (`initWorkersLogger`).
- Overlap: the in-flight chat demo work also edits `createChatRoutes()` (reasoning effort, model from `forwardedProps`). Sequence after it or rebase onto it, and record reasoning effort from the same source.
- Config: `apps/api/cloudflare.config.ts` observability block (OTLP destination), `docs/go-live.md`.
- Dependencies: none new in the Worker (`evlog` and `@tanstack/ai` already present).
- Optional features: the OTLP export to Braintrust belongs to the removable `evals` feature (shared id with `add-llm-evals`); the telemetry itself is core.
- Cost: logs only; trace sampling stays at the existing 10% production / 100% staging rates.
