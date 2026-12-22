import type { ChatMiddleware } from "@tanstack/ai";
import { createError } from "evlog";

// The slice of an evlog request logger this needs. `emit` is only called when `emit: true`.
export interface TelemetryLogger {
  set(fields: Record<string, unknown>): void;
  error(error: Error | string, fields?: Record<string, unknown>): void;
  emit(): unknown;
}

export interface AiTelemetryOptions {
  log: TelemetryLogger;
  // Extra `ai.*` fields known before the run starts (effort, turns, ...). Merged under `ai`.
  fields?: Record<string, unknown>;
  // Add the user's new turn and the reply, truncated and redacted by evlog. Never the system
  // prompt or earlier history.
  captureContent?: boolean;
  // The user's new turn, captured only with `captureContent`.
  input?: string;
  // Emit the event from the terminal hook. `false` only sets fields, for a caller (a Workflow
  // step) that owns the event and emits it itself.
  emit?: boolean;
}

export const MAX_CAPTURED_CHARS = 2000;

const truncate = (text: string) => ({
  text: text.slice(0, MAX_CAPTURED_CHARS),
  truncated: text.length > MAX_CAPTURED_CHARS,
});

// Records one `ai.*` summary per model run (model, usage, timing, outcome) onto an evlog
// logger. It observes only: every chunk passes through unchanged. Exactly one of onFinish,
// onAbort and onError fires per run in TanStack AI; a guard keeps a second one from emitting
// twice anyway.
export function createAiTelemetry(options: AiTelemetryOptions): ChatMiddleware {
  const { log, fields = {}, captureContent = false, input, emit = true } = options;
  let startedAt = 0;
  let firstTextAt: number | undefined;
  let firstReasoningAt: number | undefined;
  let lastReasoningAt: number | undefined;
  let reply = "";
  let done = false;

  function finish(
    ctx: { model: string; provider: string },
    outcome: "completed" | "aborted" | "failed",
    durationMs: number,
    extra: Record<string, unknown> = {},
  ) {
    if (done) return;
    done = true;
    const timing: Record<string, number> = { durationMs: Math.round(durationMs) };
    if (firstTextAt !== undefined) timing.firstTextMs = Math.round(firstTextAt - startedAt);
    if (firstReasoningAt !== undefined && lastReasoningAt !== undefined) {
      timing.reasoningMs = Math.round(lastReasoningAt - firstReasoningAt);
    }
    const ai: Record<string, unknown> = {
      ...fields,
      model: ctx.model,
      provider: ctx.provider,
      timing,
      outcome,
      ...extra,
    };
    if (captureContent) {
      ai.content = {
        ...(input === undefined ? {} : { input: truncate(input) }),
        output: truncate(reply),
      };
    }
    log.set({ ai });
    if (emit) log.emit();
  }

  return {
    name: "ai-telemetry",
    onStart() {
      startedAt = performance.now();
    },
    onChunk(_ctx, chunk) {
      const now = performance.now();
      if (chunk.type === "TEXT_MESSAGE_CONTENT") {
        firstTextAt ??= now;
        if (captureContent && reply.length <= MAX_CAPTURED_CHARS) reply += chunk.delta;
      } else if (chunk.type === "REASONING_MESSAGE_CONTENT") {
        firstReasoningAt ??= now;
        lastReasoningAt = now;
      }
      return chunk;
    },
    onFinish(ctx, info) {
      const usage = info.usage;
      finish(ctx, "completed", info.duration, {
        finishReason: info.finishReason ?? undefined,
        ...(usage
          ? {
              usage: {
                input: usage.promptTokens,
                output: usage.completionTokens,
                total: usage.totalTokens,
              },
            }
          : {}),
      });
    },
    onAbort(ctx, info) {
      finish(ctx, "aborted", info.duration, { abortReason: info.reason ?? "stream_cancelled" });
    },
    onError(ctx, info) {
      const cause = info.error instanceof Error ? info.error : new Error(String(info.error));
      // `internal` reaches drains only. The client's response is built by the route's error
      // handler and never sees this.
      log.error(
        createError({
          message: "AI model run failed",
          why: cause.message,
          internal: { provider: ctx.provider, model: ctx.model },
          cause,
        }),
      );
      finish(ctx, "failed", info.duration);
    },
  };
}
