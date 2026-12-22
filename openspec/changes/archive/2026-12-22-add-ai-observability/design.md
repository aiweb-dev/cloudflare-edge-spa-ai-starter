# Design

## Context

- evlog is initialized in `apps/api/src/evlog.ts` with `initLogger(toLoggerConfig(config))`, and `evlog/hono` middleware emits one wide event per `/api/*` request. There is no drain: events go to the console and Workers Logs stores them (`evlog.config.ts`). Redaction is always on.
- `createChatRoutes()` (`packages/ai-chat/src/routes.ts`) calls `chat({ stream: true })` and returns `toHttpResponse(...)`. The model streams after the handler returns, so anything recorded on the request logger after that point is lost: the request event has already been emitted.
- The chat demo work has already landed in this file (commit `a450ab0`): model comes from `forwardedProps.model` through `adapter(c, model)`, and effort through the `reasoning(c, request)` option. The overlap called out in the proposal is resolved; this change builds on that code.
- `@tanstack/ai` 1.15 supports `chat({ middleware: ChatMiddleware[] })` with `onStart`, `onChunk`, `onUsage`, `onFinish` (`finishReason`, `duration`, `usage`), `onAbort` (`reason`, `duration`) and `onError` (`error`, `duration`). The middleware context exposes `model`, `provider`, `threadId` and `requestId`. The same middleware works for `stream: false`, which the agent Workflow uses.
- `cf/config` supports `observability.traces.destinations` and `observability.logs.destinations` (OTLP destination names created in the dashboard). `apps/api/cloudflare.config.ts` already builds observability from the `Stage` record (`traceSampling`).
- evlog 2.41 exports `initWorkersLogger` (`evlog/workers`) and `createRequestLogger({ requestId, operation, waitUntil })` (`evlog`). The `evlog/ai` integration targets the Vercel AI SDK's model middleware, not TanStack AI.

## Goals / Non-Goals

**Goals:**
- One AI run event per chat run and one event per agent-task step, with the fields in `specs/observability/spec.md`.
- Keep `@cf-ai-spa/ai-chat` vendor-free: it gains a generic middleware hook and nothing else.
- A single telemetry middleware in the app, used by both the chat route and the Workflow.

**Non-Goals:**
- Custom OpenTelemetry spans or `gen_ai.*` span attributes from the Worker. Workers automatic tracing produces the spans; we don't add an OTel SDK or exporter.
- Cost in currency. Tokens are recorded; pricing per model is left to AI Gateway analytics.
- Dashboards, alerts or saved queries in Workers Observability or Braintrust.
- Telemetry for non-AI routes beyond what the request wide event already gives.

## Decisions

### 1. Package hook: `middleware?: (c, run) => ChatMiddleware[]`

`ChatRoutesOptions` gains an optional `middleware(c, run)` accessor. `run` is a small package-owned `ChatRunInfo`: `{ conversationId?, requestedModel?, reasoning?, turns: { total, sent } }`. Only the package knows how many turns `fitToBudget()` dropped, so it has to hand that over. The package spreads the result into `chat({ middleware })` and exports the `ChatRunInfo` type. It never imports evlog.

- *Alternative:* a package-level `onRunFinish(info)` callback. Rejected: it re-invents what TanStack AI middleware already models (abort, error, usage, chunk timing) and would need changing for every new field.
- *Alternative:* accept `ChatMiddleware[]` directly. Rejected: the middleware needs per-request state (the request id, the user, `waitUntil`), so it must be built per request from `c`.

### 2. App middleware: `createAiTelemetry()` in `apps/api/src/lib/ai-telemetry.ts`

One factory returns a `ChatMiddleware` bound to an evlog logger and a set of fixed fields (`operation`, user id, conversation id, turns, effort, content-capture flag). The hooks do the following:
- `onStart` records the start time.
- `onChunk` records the first text-content chunk's time (time to first text) and the first and last reasoning chunk's times (reasoning duration). It also accumulates reply text only when content capture is on. It always returns the chunk unchanged.
- `onUsage`/`onFinish` record usage and `finishReason`; `onFinish`, `onAbort` and `onError` set `outcome` (`completed` | `aborted` | `failed`), set `duration`, and emit.

Fields are grouped under an `ai` object (`ai.model`, `ai.provider`, `ai.effort`, `ai.usage.{input,output,total}`, `ai.finishReason`, `ai.timing.{durationMs,firstTextMs,reasoningMs}`, `ai.turns.{total,sent,trimmed}`, `ai.outcome`), following the evlog grouping rule. Usage fields are omitted, not zeroed, when the provider reports none. Errors go through `log.error()` with a `createError({ message, why, internal })` wrapper, so internals stay in the drain only.

### 3. Telemetry that outlives the response: a forked logger, emitted once

The chat route builds a separate `createRequestLogger({ operation: "ai.chat", requestId: <new id>, waitUntil: c.executionCtx.waitUntil.bind(c.executionCtx) })` and sets `_parentRequestId` to the request logger's id. The middleware emits it exactly once from whichever terminal hook fires first, guarded by an `emitted` flag. The streaming response keeps the isolate alive while the model streams. `waitUntil` covers the drain flush after the last chunk.

`evlog.ts` switches from `initLogger` to `initWorkersLogger(toLoggerConfig(config))`, so the forked logger emits through the same global configuration (as `apps/api/AGENTS.md` requires) and a drain added later sees both events.

- *Alternative:* keep writing to the request logger and delay its emission until the stream ends. Rejected: `evlog/hono` emits on handler return, and holding the request event hostage to a stream would change its duration semantics for every consumer.
- *Alternative:* `log.fork()`. Not provided by the Hono integration on Workers; the AGENTS.md pattern is the supported path.

### 4. Client disconnects are recorded, not acted on

This change only observes. Whether a disconnect should stop the model run is a separate behavior decision, because a persisted reply would be lost, so it is left out. When the client goes away, the Workers runtime cancels the response body, which ends the chat stream's iterator. TanStack AI fires `onAbort` for a cancelled run. As a fallback, the package wraps the stream so that cancellation reaches an `onCancel` path, and the middleware emits once with `outcome: "aborted"` and `reason: "stream_cancelled"` if no terminal hook has fired. A test cancels the response body and asserts one aborted event.

### 5. Agent Workflow: one logger per step attempt

Each `step.do` callback creates its own `createRequestLogger({ operation: "agent-task.<step>" })` with `workflow.instanceId`, `step` (`generate` | `execute` | `append`), and the user id. It emits in `finally`, so a retried attempt produces its own event. The generate step passes `createAiTelemetry()` bound to that logger into `chat({ stream: false, middleware })`. The middleware merges its `ai.*` fields into the step event and does not emit itself (an `emit: false` option), so the generate step produces one event, not two. Workflows have no `waitUntil` for steps; the step awaits `emit()` before returning.

### 6. Content capture: `AI_TELEMETRY_CONTENT` text binding, per Stage

A new `Stage.aiTelemetryContent: "off" | "on"` (both stages `"off"`) becomes the `AI_TELEMETRY_CONTENT` text binding. Locally `.dev.vars.example` documents it as `off`. When it is `on`, the chat event adds `ai.content.{input,output}`: the user's new turn and the reply, each truncated to 2,000 characters with a `truncated` flag, and passed through evlog's redaction (always on per `evlog.config.ts`). The system prompt and earlier history are never captured. The Workflow never captures content, because model-generated code can contain anything the user's prompt contained.

- *Alternative:* a secret instead of a text binding. Rejected: it is not sensitive, and declaring secrets changes how `cf dev` loads `.dev.vars` (project memory).

### 7. OTLP export: destination names per Stage, under the `evals` feature

`Stage` gains `otlp?: { traces?: string[]; logs?: string[] }`, empty in both stages. `observability.traces.destinations` and `observability.logs.destinations` are set from it only when non-empty, so with no destination nothing changes and deploys don't reference missing destinations. `docs/go-live.md` gets a section on creating Braintrust destinations in the dashboard (Observability → Destinations). It covers the traces endpoint `https://api.braintrust.dev/otel/v1/traces` with `Authorization: Bearer <key>` and `x-bt-parent: project_name:<project>`, and the logs equivalent. Sampling stays at the existing `traceSampling` rates. Logs export is what carries the AI run events, since automatic traces don't hold the `ai.*` fields.

The `otlp` Stage field, its use in the observability block and the go-live section are wrapped in `@feature:evals` markers. This change creates the `evals` manifest entry in `scripts/customize/features.json` (title, description, markers only) and adds a "without evals" scaffold matrix cell. `add-llm-evals` later extends the same entry with its files.

## Risks / Trade-offs

- [Braintrust may not render Workers spans as LLM spans, because they lack `gen_ai.*` attributes] → Export logs as well, so AI run events (joined by request id) are reviewable. Verify with a real destination during go-live. Custom spans stay a non-goal until Workers supports them.
- [The middleware hook surface of TanStack AI 1.x changes in a minor release] → Telemetry is isolated to one file, with package tests asserting that `chat()` receives the middleware and app tests asserting the emitted fields from a mocked stream.
- [Double emission when several terminal hooks fire (e.g., `onError` then `onFinish`)] → The `emitted` guard, plus a test that drives each terminal path once.
- [A truncated content capture still contains personal data] → Off by default in every Stage, documented as a per-environment decision, and redacted. Only the new turn and the reply are captured, never history.
- [The runtime does not cancel the body on disconnect, or TanStack AI does not fire `onAbort` on cancel] → The package's cancel wrapper is the fallback signal. If neither fires, the run event is emitted when the stream ends as `completed`, which is accurate for a model that kept running.
- [`initWorkersLogger` differs from `initLogger` in defaults] → Same `toLoggerConfig(config)` input. Existing tests cover the request event shape.

## Migration Plan

Additive. Deploying changes log volume slightly (one extra event per chat run and per agent step). No data migration. Rollback is a normal version rollback. The OTLP export does nothing until destination names are added to a Stage and the Worker is redeployed.

## Open Questions

- The exact Braintrust logs OTLP endpoint and whether `x-bt-parent` is required on it. This only affects the go-live doc text, which is checked against Braintrust's docs when written.
