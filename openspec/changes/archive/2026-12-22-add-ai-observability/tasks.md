# Tasks

## 1. Package hook in @cf-ai-spa/ai-chat

- [x] 1.1 In `packages/ai-chat/src/types.ts`, add and export `ChatRunInfo` (`conversationId?`, `requestedModel?`, `reasoning?`, `turns: { total, sent }`). In `routes.ts`, add the optional `middleware?: (c, run: ChatRunInfo) => ChatMiddleware[]` option and pass its result to `chat({ middleware })`. Compute `turns.sent` from `fitToBudget()`'s result. Export the type from `src/index.ts`. Verify `pnpm --filter @cf-ai-spa/ai-chat typecheck` passes
- [x] 1.2 Wrap the streamed run so cancelling the response body reaches the middleware once (the design's decision 4 fallback), and keep `persistAssistantReply` behavior unchanged. Add cases to `src/__tests__/routes.test.ts`: the accessor receives the correct `ChatRunInfo` with and without trimming and with a persisted conversation; the middleware reaches the mocked `chat()`; an omitted option passes no middleware; cancelling the response body signals cancellation once. Verify `pnpm --filter @cf-ai-spa/ai-chat test` passes
- [x] 1.3 Update `packages/ai-chat/AGENTS.md` (exports table, options paragraph, wiring snippet) for `middleware` and `ChatRunInfo`, and state that the package never imports a logger. Verify `pnpm lint` passes, including `scripts/check-package-boundaries.ts`

## 2. Logger setup and the telemetry middleware

- [x] 2.1 In `apps/api/src/evlog.ts`, switch `initLogger` to `initWorkersLogger(toLoggerConfig(config))` from `evlog/workers`. Verify `pnpm --filter @cf-ai-spa/api test` still passes and the request wide event shape is unchanged in an existing test
- [x] 2.2 Add `apps/api/src/lib/ai-telemetry.ts` with `createAiTelemetry({ log, fields, captureContent, emit })` returning a `ChatMiddleware`. It records the `ai.*` fields from design decision 2 (model, provider, effort, usage omitted when absent, finishReason, `timing.durationMs/firstTextMs/reasoningMs`, `turns.total/sent/trimmed`, outcome), handles `completed | aborted | failed` with a structured `createError` on failure, and guards against emitting twice. With `captureContent`, it adds `ai.content.input/output`, each truncated to 2,000 characters with a `truncated` flag. With `emit: false`, it only sets fields
- [x] 2.3 Add `apps/api/src/__tests__/ai-telemetry.test.ts`, which drives the middleware hooks directly with a memory/silent logger: a completed run with usage, a run with no usage (fields absent, not zero), a reasoning-then-text run (`firstTextMs` and `reasoningMs`), onError (failed and structured error), onAbort (aborted with reason), several terminal hooks firing (one emission), content off (no `ai.content`), content on (truncated, never the system prompt), and `emit: false`. Verify `pnpm --filter @cf-ai-spa/api test` passes

## 3. Chat route wiring and content-capture setting

- [x] 3.1 Add `aiTelemetryContent: "off" | "on"` to `Stage` in `apps/api/cloudflare.config.ts` (`"off"` for both stages) and bind it as `AI_TELEMETRY_CONTENT`. Add it to `src/env.ts` and to `.dev.vars.example` (as `off`, with a comment). Verify `pnpm --filter @cf-ai-spa/api typecheck` passes, including `config.check.ts`
- [x] 3.2 In `apps/api/src/routes/ai.ts`, supply `middleware: (c, run)`. It creates a `createRequestLogger({ operation: "ai.chat", waitUntil })` with `_parentRequestId` set to the request logger's request id and the user id, conversation id, turns and effort from `run`, and returns `[createAiTelemetry(...)]` with `captureContent` read from `AI_TELEMETRY_CONTENT === "on"`. Verify typecheck passes
- [x] 3.3 Extend `apps/api/src/__tests__/ai.test.ts` (with `mockTanstackAi`, which must drive the passed middleware's hooks, so extend the mock in `setup/mock-ai.ts` if needed). Assert one `ai.chat` event per streamed reply carrying `_parentRequestId` equal to the request event's id and the expected `ai.*` fields; the request event still emitted once; no `ai.content` by default; content present when `AI_TELEMETRY_CONTENT=on` via `miniflare.bindings` or a per-test override; a model error yields a failed event and no internal details in the client response. Verify `pnpm --filter @cf-ai-spa/api test` passes
- [x] 3.4 Document AI run telemetry in `apps/api/AGENTS.md` (the `ai.chat` event, `_parentRequestId`, `AI_TELEMETRY_CONTENT` and its privacy default) and add a one-line pointer in root `AGENTS.md` under AI Integration. Verify `pnpm lint` passes

## 4. Agent-task Workflow step events

- [x] 4.1 In `apps/api/src/workflows/agent-task.ts`, create a logger per `step.do` attempt (`operation: "agent-task.generate" | ".execute" | ".append"`, with `workflow.instanceId`, `step`, user id, duration and outcome). Record errors with `log.error()` and `await log.emit()` in `finally`. The generate step passes `createAiTelemetry({ emit: false, captureContent: false })` bound to its logger into `chat({ stream: false, middleware })`. Verify typecheck passes
- [x] 4.2 Extend `apps/api/src/__tests__/agent.test.ts`: a successful task emits one event per step with the instance id, the generate event carries `ai.model` and usage, a throwing sandbox step yields a failed `agent-task.execute` event, and no content is captured. Verify `pnpm --filter @cf-ai-spa/api test` passes
- [x] 4.3 Note the per-step events in the `AgentTaskWorkflow` bullet of `apps/api/AGENTS.md`. Verify `pnpm lint` passes

## 5. Optional OTLP export under the `evals` feature

- [x] 5.1 Add `otlp?: { traces?: string[]; logs?: string[] }` to `Stage` (unset in both stages) and set `observability.traces.destinations` / `observability.logs.destinations` only when they are non-empty, all inside `@feature:evals` markers (no marker on an import or export line). Verify `pnpm --filter @cf-ai-spa/api typecheck` passes and that a build without destinations produces the same observability block as before
- [x] 5.2 Add a "Export traces to Braintrust" section to `docs/go-live.md` inside `@feature:evals` HTML-comment markers. It covers creating traces and logs destinations in Observability → Destinations with the Braintrust OTLP endpoints and headers (checked against current Braintrust docs), adding the names to the Stage's `otlp`, redeploying, the unchanged sampling rates, and the content-capture privacy note. Verify the section renders and links resolve
- [x] 5.3 Add an `evals` entry to `scripts/customize/features.json` (title, description, no files yet, `removeLines`/`replacements` only where a marker can't be used) and a `{ name: without evals, ... }` cell in `.github/workflows/scaffold.yml`, adding `evals` to the other cells' keep lists. Verify the customize tests pass (`pnpm --filter ./scripts test` or the repo's customize test command) and `scripts/ci/scaffold-check.sh` succeeds locally for the "without evals" set

## 6. Integration checks

- [x] 6.1 Run `pnpm lint`, `pnpm typecheck` and `pnpm run test` at the root and verify all pass
- [x] 6.2 Run `pnpm customize` into a temp directory with `evals` removed, and verify typecheck and tests pass there and that no `otlp`, destination or Braintrust text remains
- [x] 6.3 Run `pnpm evlog map --no-write` from `apps/api` and verify the chat route and the Workflow steps show as covered

## Workflow follow-up

- With the user's go-ahead only (billed and account-bound): create a Braintrust destination for staging, deploy staging, send one chat message, and confirm the trace and the `ai.chat` log arrive in Braintrust. Record the result in the go-live doc's troubleshooting table if anything differed.
- Archive the change once `production-readiness` (which introduces the `observability` capability) is archived, or archive in either order since this delta only adds requirements.
