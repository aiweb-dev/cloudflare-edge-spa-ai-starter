# Proposal

## Why

The `/chat` page is the starter's showcase, but with the default reasoning model (`@cf/zai-org/glm-5.3`) it looks broken: the "Thinking…" indicator disappears as soon as the assistant message is created, and the bubble stays blank while the model reasons (up to ~20 s), because only text parts are rendered. The page is also a hand-rolled textarea that shows little of what the starter's AI layer can do, and it is wired into core files, so forks that want their own UI have to untangle it by hand.

## What Changes

- Fix the loading state: an indicator stays visible until answer text arrives, and the model's reasoning streams into a collapsible block above the answer.
- Rebuild the chat page from ai-elements: prompt input with an auto-growing textarea, toolbar and a submit button that becomes **Stop** while streaming; copy action on assistant messages; context-usage meter.
- Model picker limited to the server allowlist; add `@cf/openai/gpt-oss-120b` as a second model from a different family.
- Reasoning-effort picker that offers only the levels the selected model supports.
- Chat API accepts the model and reasoning effort inside `forwardedProps` (where `useChat` actually sends them), validated against the allowlist and each model's supported levels. The existing top-level `model` field, which `useChat` never populates, is removed. **BREAKING** for any non-`useChat` client sending a top-level `model` (none in this repo).
- Move the chat page into `apps/web/src/features/chat/` and register a new optional feature, `chat-demo`, so `pnpm customize` removes the demo page, its nav/home links and the `/chat` sign-in redirect default. Server additions and new ai-elements components stay in core.

Out of scope: conversation list/history panel, regenerate, attachments, voice, tool calls in the UI.

## Capabilities

### New Capabilities
- `chat-demo`: the demo chat page's user-facing behaviour (loading and reasoning display, prompt input with stop, model/effort pickers, context meter, copy) and its removability as the `chat-demo` optional feature.

### Modified Capabilities
- `ai-integration`: the chat endpoint gains per-request model selection from an allowlist with display metadata and per-model reasoning effort, both carried in `forwardedProps`.

## Impact

- `packages/shared/src/schemas/chat.ts`: allowlist, model metadata, request schema (`forwardedProps.model`, `forwardedProps.effort`; top-level `model` removed).
- `packages/ai-chat`: `ChatRequest` type and an optional reasoning accessor passed to `chat()`.
- `apps/api/src/routes/ai.ts`: supplies the reasoning mapping; tests in `apps/api/src/__tests__/ai.test.ts` and `packages/ai-chat` tests.
- `packages/ui`: new ai-elements (prompt input, reasoning, context) and the shadcn/Radix primitives they need (new dependencies).
- `apps/web`: `features/chat/*`, slimmer `routes/chat.tsx`, feature markers in `__root.tsx`, `routes/index.tsx`, `routes/sign-in.tsx`.
- `scripts/customize/features.json`, its tests, and the scaffold CI matrix: new `chat-demo` feature.
- README / AGENTS.md: chat demo notes inside feature markers.
- Workers AI spend unchanged per message.
