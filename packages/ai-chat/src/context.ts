import type { StreamChunk } from "@tanstack/ai";
import type { ChatTurn } from "./types.js";

// Keeps the newest messages whose combined length fits the budget, so a long
// conversation becomes a sliding window instead of an ever-growing (and ever more
// expensive) prompt. The newest message is always kept; the request schema caps its size.
export function fitToBudget<T extends Pick<ChatTurn, "content">>(
  messages: T[],
  maxChars: number,
): T[] {
  let total = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    total += messages[i]?.content.length ?? 0;
    if (total > maxChars && i < messages.length - 1) break;
    start = i;
  }
  return messages.slice(start);
}

// Passes chunks through unchanged while collecting the assistant's text, then
// saves it (once) when the stream completes.
export async function* persistAssistantReply(
  stream: AsyncIterable<StreamChunk>,
  store: { append(turns: ChatTurn[]): Promise<void> },
): AsyncIterable<StreamChunk> {
  let text = "";
  for await (const chunk of stream) {
    if (chunk.type === "TEXT_MESSAGE_CONTENT") text += chunk.delta;
    yield chunk;
  }
  if (text) await store.append([{ role: "assistant", content: text }]);
}
