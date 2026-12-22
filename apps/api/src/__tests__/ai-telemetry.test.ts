import type { StreamChunk } from "@tanstack/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAiTelemetry, MAX_CAPTURED_CHARS } from "../lib/ai-telemetry.js";

// Drives the middleware hooks directly with a recording logger; no model, no Worker.
function fakeLog() {
  const sets: Record<string, unknown>[] = [];
  const errors: unknown[] = [];
  let emits = 0;
  return {
    log: {
      set: (f: Record<string, unknown>) => void sets.push(f),
      error: (e: unknown) => void errors.push(e),
      emit: () => void emits++,
    },
    sets,
    errors,
    emitted: () => emits,
    ai: () => sets.at(-1)?.ai as Record<string, any>,
  };
}

const ctx = { model: "m1", provider: "workers-ai" } as any;
const text = (delta: string) => ({ type: "TEXT_MESSAGE_CONTENT", delta }) as unknown as StreamChunk;
const reasoning = (delta: string) =>
  ({ type: "REASONING_MESSAGE_CONTENT", delta }) as unknown as StreamChunk;

afterEach(() => vi.restoreAllMocks());

describe("createAiTelemetry", () => {
  it("records a completed run with usage and emits once", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({
      log: t.log,
      fields: { effort: "low", turns: { total: 3, sent: 2, trimmed: 1 } },
    });
    await mw.onStart?.(ctx);
    await mw.onChunk?.(ctx, text("hi"));
    await mw.onFinish?.(ctx, {
      finishReason: "stop",
      duration: 120,
      content: "hi",
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
    expect(t.emitted()).toBe(1);
    expect(t.ai()).toMatchObject({
      model: "m1",
      provider: "workers-ai",
      effort: "low",
      outcome: "completed",
      finishReason: "stop",
      usage: { input: 10, output: 5, total: 15 },
      turns: { total: 3, sent: 2, trimmed: 1 },
      timing: { durationMs: 120 },
    });
    expect(t.ai().timing.firstTextMs).toBeTypeOf("number");
  });

  it("omits usage, not zeroes it, when the provider reports none", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log });
    await mw.onStart?.(ctx);
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 1, content: "" });
    expect("usage" in t.ai()).toBe(false);
    expect(t.emitted()).toBe(1);
  });

  it("records time to first text and reasoning time", async () => {
    const t = fakeLog();
    const now = vi.spyOn(performance, "now");
    const mw = createAiTelemetry({ log: t.log });
    now.mockReturnValue(1000);
    await mw.onStart?.(ctx);
    now.mockReturnValue(1100);
    await mw.onChunk?.(ctx, reasoning("a"));
    now.mockReturnValue(1500);
    await mw.onChunk?.(ctx, reasoning("b"));
    now.mockReturnValue(1600);
    await mw.onChunk?.(ctx, text("x"));
    now.mockReturnValue(1700);
    await mw.onChunk?.(ctx, text("y"));
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 700, content: "xy" });
    expect(t.ai().timing).toEqual({ durationMs: 700, firstTextMs: 600, reasoningMs: 400 });
  });

  it("passes chunks through unchanged", async () => {
    const mw = createAiTelemetry({ log: fakeLog().log });
    await mw.onStart?.(ctx);
    const chunk = text("same");
    expect(await mw.onChunk?.(ctx, chunk)).toBe(chunk);
  });

  it("records a failure with a structured error", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log });
    await mw.onStart?.(ctx);
    await mw.onError?.(ctx, { error: new Error("upstream 500"), duration: 30 });
    expect(t.ai().outcome).toBe("failed");
    expect(t.errors).toHaveLength(1);
    expect(t.errors[0]).toMatchObject({ message: "AI model run failed", why: "upstream 500" });
    expect(t.emitted()).toBe(1);
  });

  it("records an abort with its reason", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log });
    await mw.onStart?.(ctx);
    await mw.onAbort?.(ctx, { reason: "stream_cancelled", duration: 40 });
    expect(t.ai()).toMatchObject({ outcome: "aborted", abortReason: "stream_cancelled" });
    expect(t.ai().timing.durationMs).toBe(40);
  });

  it("emits once when several terminal hooks fire", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log });
    await mw.onStart?.(ctx);
    await mw.onError?.(ctx, { error: new Error("x"), duration: 1 });
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 2, content: "" });
    await mw.onAbort?.(ctx, { duration: 3 });
    expect(t.emitted()).toBe(1);
    expect(t.ai().outcome).toBe("failed");
  });

  it("captures no content by default", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log, input: "secret question" });
    await mw.onStart?.(ctx);
    await mw.onChunk?.(ctx, text("secret answer"));
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 1, content: "secret answer" });
    expect("content" in t.ai()).toBe(false);
    expect(JSON.stringify(t.sets)).not.toContain("secret");
  });

  it("captures the new turn and reply, truncated, when enabled", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({
      log: t.log,
      captureContent: true,
      input: "q".repeat(MAX_CAPTURED_CHARS + 50),
    });
    await mw.onStart?.(ctx);
    await mw.onChunk?.(ctx, text("short reply"));
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 1, content: "short reply" });
    const content = t.ai().content;
    expect(content.input.text).toHaveLength(MAX_CAPTURED_CHARS);
    expect(content.input.truncated).toBe(true);
    expect(content.output).toEqual({ text: "short reply", truncated: false });
  });

  it("only sets fields with emit: false", async () => {
    const t = fakeLog();
    const mw = createAiTelemetry({ log: t.log, emit: false });
    await mw.onStart?.(ctx);
    await mw.onFinish?.(ctx, { finishReason: "stop", duration: 1, content: "" });
    expect(t.ai().outcome).toBe("completed");
    expect(t.emitted()).toBe(0);
  });
});
