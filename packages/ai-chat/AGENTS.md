# @cf-ai-spa/ai-chat — AGENTS.md

Streaming chat route over TanStack AI, with optional persisted history. Private workspace package (TypeScript source, no build step). It depends on `@tanstack/ai` (pinned at 0.65, see root `AGENTS.md` Gotchas) and `@cf-ai-spa/hono-kit`, and never on `@cloudflare/tanstack-ai`, bindings or an app's `Env`: the app builds the adapter and the history store (root `AGENTS.md`, "Package boundary").

## Exports

| Export | Purpose |
|---|---|
| `createChatRoutes(options)` | Hono sub-app with `POST /chat`: validate → trim context → `chat()` → `toHttpResponse()` |
| `fitToBudget(messages, maxChars)` | Sliding window over the newest messages; the newest is always kept |
| `persistAssistantReply(stream, store)` | Passes chunks through, then saves the assistant's text once when the stream completes |
| `ChatTurn`, `ChatRequest`, `HistoryStore` | `{ role: "user" \| "assistant"; content }`, the shape the request schema must produce, and `{ list(), append(turns) }` |

`createChatRoutes` options: `requestSchema` (app-owned zod schema: size caps, model allowlist, rejects client `"system"` messages; its output must match `ChatRequest`), `systemPrompt` (server-owned), `adapter(c, model)` (any TanStack AI text adapter), `maxContextChars`, and optional `history(c, conversationId)`. With `history` and a `forwardedProps.conversationId`, the stored history is authoritative and only the client's new user turn is used (the user turn is saved before streaming, the reply after).

## Wiring (see `apps/api/src/routes/ai.ts`)

```ts
export const aiRoutes = createChatRoutes<Env, typeof ChatRequestSchema>({
  requestSchema: ChatRequestSchema,
  systemPrompt: CHAT_SYSTEM_PROMPT,
  maxContextChars: MAX_CONTEXT_CHARS,
  adapter: (c, model) => createWorkersAiChat(model ?? DEFAULT_MODEL, { binding: c.env.AI.gateway(c.env.AI_GATEWAY_ID), ... }),
  history: (c, id) => { const stub = c.env.CONVERSATION.getByName(...); return { list: () => stub.list(), append: (t) => stub.append(t) }; },
});
// index.ts: .route("/api/ai", aiRoutes)  — mounted after the auth middleware, so AppType keeps its types
```

Another provider only changes `adapter`: return any TanStack AI text adapter built from the app's own bindings or secrets (this package never reads them). Another store (D1, KV, a Durable Object) only has to implement `HistoryStore`. Tests use plain Vitest with `chat()` mocked and an in-memory `HistoryStore`; the app's tests mock `@tanstack/ai` the same way (`mockTanstackAi`).
