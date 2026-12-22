// Server-owned prompts. This module has no imports, so Node tooling (scripts, eval runners)
// can load it without the Worker runtime.

// Clients cannot send system messages (the request schema rejects them).
export const CHAT_SYSTEM_PROMPT =
  "You are a helpful assistant for developers building on Cloudflare. " +
  "Answer concisely in Markdown, with fenced code blocks for code.";
