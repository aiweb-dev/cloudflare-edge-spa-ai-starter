import type { StreamChunk } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { fitToBudget, persistAssistantReply } from "../context.js";
import type { ChatTurn } from "../types.js";

const msg = (content: string, role: ChatTurn["role"] = "user"): ChatTurn => ({ role, content });

describe("fitToBudget", () => {
  it("keeps everything that fits", () => {
    const messages = [msg("aa"), msg("bb", "assistant"), msg("cc")];
    expect(fitToBudget(messages, 6)).toEqual(messages);
  });

  it("drops the oldest messages first, as a sliding window", () => {
    const messages = [msg("aa"), msg("bb", "assistant"), msg("cc")];
    expect(fitToBudget(messages, 5)).toEqual([msg("bb", "assistant"), msg("cc")]);
  });

  it("always keeps the newest message, even when it alone exceeds the budget", () => {
    expect(fitToBudget([msg("aa"), msg("too long")], 3)).toEqual([msg("too long")]);
  });

  it("does not mutate its input", () => {
    const messages = [msg("aa"), msg("bb")];
    fitToBudget(messages, 2);
    expect(messages).toHaveLength(2);
  });
});

const text = (delta: string): StreamChunk =>
  ({ type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta, timestamp: 0 }) as StreamChunk;
const other = { type: "RUN_FINISHED", timestamp: 0 } as unknown as StreamChunk;

async function* stream(...chunks: StreamChunk[]) {
  for (const chunk of chunks) yield chunk;
}

function recordingStore() {
  const saved: ChatTurn[][] = [];
  return {
    saved,
    store: {
      async append(turns: ChatTurn[]) {
        saved.push(turns);
      },
    },
  };
}

describe("persistAssistantReply", () => {
  it("passes chunks through unchanged and saves the joined reply once, after the stream", async () => {
    const { saved, store } = recordingStore();
    const chunks = [text("Hel"), other, text("lo")];
    const seen: StreamChunk[] = [];
    for await (const chunk of persistAssistantReply(stream(...chunks), store)) {
      seen.push(chunk);
      expect(saved).toHaveLength(0);
    }
    expect(seen).toEqual(chunks);
    expect(saved).toEqual([[{ role: "assistant", content: "Hello" }]]);
  });

  it("saves nothing when the model produced no text", async () => {
    const { saved, store } = recordingStore();
    for await (const _ of persistAssistantReply(stream(other), store)) {
      // drain
    }
    expect(saved).toEqual([]);
  });
});
