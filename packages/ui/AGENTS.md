# packages/ui — AGENTS.md

Package-specific notes. Repo-wide UI conventions live in the root `AGENTS.md`.

- AI Elements were hand-ported from the `ai-elements` registry (elements.ai-sdk.dev), with `ai` SDK types replaced by local types for TanStack AI compatibility
- MessageResponse uses Streamdown with `@streamdown/code` and `@streamdown/math` plugins for markdown rendering
- Also ported: `reasoning` (collapsible block, open while `isStreaming`, then collapses with "Thought for N seconds"), `prompt-input` and `context`. They are reduced versions of the registry components:
  - `prompt-input`: textarea (auto-grows with CSS `field-sizing`, Enter sends, Shift+Enter newline), footer, tools, select wrappers and a submit button that becomes Stop (`onStop`) while `status` is `streaming` or `submitted`. No attachments, speech or command menu, so no `ai` file-part types are needed
  - `context`: a usage meter (`used` / `max` in a unit the caller names, a full-budget note). No token breakdown or pricing rows
  - `reasoning` and `prompt-input` use local state instead of the registry's controllable-state helper
- The shadcn primitives they need (`collapsible`, `select`, `hover-card`, `progress`) live on the main entry; the ai-elements go on the `./ai-elements` subpath
