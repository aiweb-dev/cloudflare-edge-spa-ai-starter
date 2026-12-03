# packages/ui — AGENTS.md

Package-specific notes. Repo-wide UI conventions live in the root `AGENTS.md`.

- AI Elements were hand-ported from the `ai-elements` registry (elements.ai-sdk.dev), with `ai` SDK types replaced by local types for TanStack AI compatibility
- MessageResponse uses Streamdown with `@streamdown/code` and `@streamdown/math` plugins for markdown rendering
- PromptInput was not installed (requires 6+ missing shadcn deps and `ai` file-part types)
