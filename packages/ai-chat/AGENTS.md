# @cf-ai-spa/ai-chat — AGENTS.md

Streaming chat route over TanStack AI, with optional persisted history. Private workspace package (TypeScript source, no build step). It depends on `@tanstack/ai` (1.x, see root `AGENTS.md` Gotchas) and `@cf-ai-spa/hono-kit`, and never on `@tanstack/ai-cloudflare`, bindings or an app's `Env`: the app builds the adapter and the history store (root `AGENTS.md`, "Package boundary").

## Exports

| Export | Purpose |
|---|---|
| `createChatRoutes(options)` | Hono sub-app with `POST /chat`: validate → trim context → `chat()` → `toHttpResponse()` |
| `fitToBudget(messages, maxChars)` | Sliding window over the newest messages; the newest is always kept |
| `persistAssistantReply(stream, store)` | Passes chunks through, then saves the assistant's text once when the stream completes |
| `ChatTurn`, `ChatRequest`, `HistoryStore` | `{ role: "user" \| "assistant"; content }`, the shape the request schema must produce, and `{ list(), append(turns) }` |
| `ChatRunInfo` | What the `middleware` accessor learns about a run: `{ conversationId?, requestedModel?, reasoning?, newTurn, turns: { total, sent } }` (`total - sent` turns were trimmed by `fitToBudget`) |

`createChatRoutes` options: `requestSchema` (app-owned zod schema: size caps, model allowlist, rejects client `"system"` messages; its output must match `ChatRequest`), `systemPrompt` (server-owned), `adapter(c, model)` (any TanStack AI text adapter; `model` is `forwardedProps.model`, which `useChat` sends via `sendMessage(..., { body })`), optional `reasoning(c, request)` (the `ReasoningLevel` passed to `chat()`, e.g. from `forwardedProps.effort`; omitted means the model's own default), `maxContextChars`, optional `middleware(c, run)` (TanStack AI `ChatMiddleware[]` for the run, built per request from the context and a `ChatRunInfo`; it is passed to `chat({ middleware })`), and optional `history(c, conversationId)`. With `history` and a `forwardedProps.conversationId`, the stored history is authoritative and only the client's new user turn is used (the user turn is saved before streaming, the reply after). The package owns one `AbortController` per run, shared by `chat()` and `toHttpResponse()`, so cancelling the response body aborts the run and the middleware's `onAbort` fires once. The package never imports a logger or any telemetry vendor: the app's middleware decides what to record (`apps/api/AGENTS.md`).

## Wiring (see `apps/api/src/routes/ai.ts`; `CHAT_SYSTEM_PROMPT` lives in `apps/api/src/prompts.ts`)

```ts
export const aiRoutes = createChatRoutes<Env, typeof ChatRequestSchema>({
  requestSchema: ChatRequestSchema,
  systemPrompt: CHAT_SYSTEM_PROMPT,
  maxContextChars: MAX_CONTEXT_CHARS,
  reasoning: (_c, req) => req.forwardedProps?.effort as ReasoningLevel | undefined,
  middleware: (c, run) => [createAiTelemetry({ /* logger, fields from `run` */ })],
  adapter: (c, model) => createWorkersAiChat(model ?? DEFAULT_MODEL, { binding: c.env.AI.gateway(c.env.AI_GATEWAY_ID), ... }),
  history: (c, id) => { const stub = c.env.CONVERSATION.getByName(...); return { list: () => stub.list(), append: (t) => stub.append(t) }; },
});
// index.ts: .route("/api/ai", aiRoutes)  — mounted after the auth middleware, so AppType keeps its types
```

Another provider only changes `adapter`: return any TanStack AI text adapter built from the app's own bindings or secrets (this package never reads them). Another store (D1, KV, a Durable Object) only has to implement `HistoryStore`. Tests use plain Vitest with `chat()` mocked and an in-memory `HistoryStore`; the app's tests mock `@tanstack/ai` the same way (`mockTanstackAi`).
