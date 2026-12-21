# Tasks

## 1. Shared model metadata and request schema

- [x] 1.1 In `packages/shared/src/schemas/chat.ts`, add `@cf/openai/gpt-oss-120b` to `ALLOWED_MODELS`, add `EffortLevel` (`low | medium | high | max`) and `CHAT_MODELS` (label, description, effortLevels, defaultEffort per allowed model; GLM 5.3 gets `low | high | max` (default `high`), GPT-OSS 120B `low | medium | high` (default `medium`)), and export them from the schemas index; verify `pnpm --filter @cf-ai-spa/shared typecheck` passes and a model missing from `CHAT_MODELS` is a type error
- [x] 1.2 Change `ChatRequestSchema`: remove top-level `model`, extend `forwardedProps` with `model` (allowlist enum) and `effort` (EffortLevel), refine effort against `CHAT_MODELS[model ?? DEFAULT_MODEL].effortLevels`; update `packages/shared/src/__tests__/schemas.test.ts` (allowlisted / non-allowlisted model in forwardedProps, supported / unsupported effort, effort without model uses default's levels, top-level `model` ignored) and verify `pnpm --filter @cf-ai-spa/shared test` passes

## 2. Chat route reasoning pass-through

- [x] 2.1 In `packages/ai-chat`, extend `ChatRequest` with `forwardedProps.model?` / `forwardedProps.effort?`, read the model from `forwardedProps` for `adapter(c, model)`, add optional `reasoning(c, request)` to `ChatRoutesOptions` and pass its result to `chat({ reasoning })`; update `src/__tests__/routes.test.ts` (model from forwardedProps reaches the adapter; reasoning accessor result reaches `chat()`; omitted accessor sends no reasoning) and verify `pnpm --filter @cf-ai-spa/ai-chat test` passes
- [x] 2.2 Update `packages/ai-chat/AGENTS.md` (options table and wiring snippet) for `reasoning` and the forwardedProps model; verify the snippet matches `apps/api/src/routes/ai.ts` after 2.3
- [x] 2.3 In `apps/api/src/routes/ai.ts`, supply `reasoning: (_c, req) => req.forwardedProps?.effort`; add cases to `apps/api/src/__tests__/ai.test.ts` (400 for non-allowlisted forwardedProps model and unsupported effort, model and effort reach the mocked `chat()`), and verify `pnpm --filter @cf-ai-spa/api test` and `pnpm --filter @cf-ai-spa/api typecheck` pass
- [x] 2.4 Update root `AGENTS.md` (AI Integration: model allowlist now has metadata and effort; model/effort travel in `forwardedProps`) and the README chat section; verify `pnpm lint` passes

## 3. ai-elements ports in packages/ui

- [x] 3.1 Add the shadcn primitives the ports need (`collapsible`, `select`, `hover-card`, `progress`, plus any `input-group`/`dropdown-menu` the registry markup uses) and their Radix dependencies to `packages/ui`; export them from `src/index.ts`; run `pnpm install` and `pnpm approve-builds` if prompted, and verify `pnpm --filter @cf-ai-spa/ui typecheck` passes
- [x] 3.2 Port `reasoning.tsx` (`Reasoning`, `ReasoningTrigger`, `ReasoningContent`; open while `isStreaming`, auto-collapse after, "Thought for Ns") and export it on the ai-elements subpath; verify typecheck passes
- [x] 3.3 Port `prompt-input.tsx` (`PromptInput`, `PromptInputTextarea` with auto-grow and Enter/Shift+Enter, `PromptInputFooter`, `PromptInputTools`, `PromptInputSubmit` with `status` and `onStop`, `PromptInputSelect*`; no attachments/speech) and export it on the ai-elements subpath; verify typecheck passes
- [x] 3.4 Port `context.tsx` (`Context`, `ContextTrigger`, `ContextContent` showing used/max and a trimming note; no pricing rows) and export it on the ai-elements subpath; verify typecheck passes
- [x] 3.5 Update `packages/ui/AGENTS.md` (which elements are ported, what was left out, local types replacing `ai` types); verify `pnpm lint` passes

## 4. Chat demo feature in apps/web

- [x] 4.1 Create `apps/web/src/features/chat/use-chat-settings.ts` (model/effort state from `CHAT_MODELS`, localStorage persistence, fallback to `DEFAULT_MODEL` for unknown stored ids, effort reset when the new model lacks it) and `context-usage.ts` (chars of user/assistant text parts vs `MAX_CONTEXT_CHARS`); verify `pnpm --filter @cf-ai-spa/web typecheck` passes
- [x] 4.2 Create `chat-messages.tsx`: user bubbles; assistant messages with `Reasoning` for `thinking` parts, `MessageResponse` for text, copy action on completed replies; pending row while loading and the last assistant message has no text; verify typecheck passes
- [x] 4.3 Create `chat-prompt.tsx`: `PromptInput` with textarea, model select, effort select (hidden without levels), `Context` meter, and submit that becomes Stop while streaming; verify typecheck passes
- [x] 4.4 Create `chat-page.tsx` owning `useChat` (send with `{ body: { model, effort } }` per message, `stop`, existing empty state and suggestions with model-neutral copy, error banner) and reduce `routes/chat.tsx` to the route definition, auth `beforeLoad` and `component: ChatPage`; verify `pnpm --filter @cf-ai-spa/web typecheck` and `pnpm --filter @cf-ai-spa/web build` pass
- [ ] 4.5 Run the app (`pnpm dev`), sign in, and check in the browser: pending indicator stays until answer text, reasoning block opens then collapses, Enter/Shift+Enter, Stop keeps the partial reply, switching model and effort changes the next request's `forwardedProps` (network tab), copy works, context meter grows. Send one message after Stop and confirm the next reply succeeds (dangling user-turn risk); if it fails, save partial text on abort in `persistAssistantReply` with a test. Keep live messages to a handful (billed)

## 5. chat-demo optional feature

- [x] 5.1 Add `@feature:chat-demo:begin/end` JSX comment markers around the nav `<Link to="/chat">` in `routes/__root.tsx` and the "Try the Chat" link in `routes/index.tsx`; verify `pnpm lint` passes with markers present
- [x] 5.2 Add the `chat-demo` entry to `scripts/customize/features.json` (title, description, `dependsOn: []`, delete `apps/web/src/features/chat` files and `apps/web/src/routes/chat.tsx`, `replacements` for `redirect = "/chat"` → `redirect = "/"` in `routes/sign-in.tsx`, `removeLines`/markers for README and AGENTS demo lines); verify `node --test "scripts/customize/*.test.ts"` passes, including the pattern-still-matches checks
- [x] 5.3 Add a `without chat demo` cell to `.github/workflows/scaffold.yml` and add `chat-demo` to the other cells' keep-lists; verify locally with `scripts/ci/scaffold-check.sh "sandbox,agent-tasks,email,social-login" <tmpdir>` that typecheck, lint, tests and build pass with the feature removed and no `/chat` route exists

## 6. Integration check

- [x] 6.1 Run `pnpm lint`, `pnpm typecheck` and `pnpm run test` at the root and confirm all pass

## Workflow follow-up

- Archive the change after review (`opsx:archive`), syncing the `chat-demo` and `ai-integration` deltas into the main specs.
