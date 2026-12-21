import { MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";
import type { UIMessage } from "@tanstack/ai-react";

// The server's budget (MAX_CONTEXT_CHARS, a sliding window) is in characters, so the meter
// counts characters of the user and assistant text that is sent. Reasoning is not persisted
// or re-sent, so it is not counted.
export function contextUsage(messages: readonly UIMessage[]) {
  let used = 0;
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    for (const part of message.parts ?? []) {
      if (part.type === "text") used += part.content.length;
    }
  }
  return { used, max: MAX_CONTEXT_CHARS };
}
