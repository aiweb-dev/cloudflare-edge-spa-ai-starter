import { createError, createRequestLogger } from "evlog";
import type { TelemetryLogger } from "./ai-telemetry.js";

export interface StepLogOptions {
  // Event name, e.g. "agent-task.generate".
  operation: string;
  // Fields set before the step runs (instance id, step, user id), grouped as the caller likes.
  fields: Record<string, unknown>;
  // Registers the drain flush with the runtime, when the caller has one.
  waitUntil?: (promise: Promise<unknown>) => void;
}

// Runs one Workflow step body under its own wide event. A retried step runs this again, so
// every attempt emits its own event and failed attempts stay visible. The step's result and
// errors are untouched: a failure is recorded, then rethrown for the Workflow to retry.
export async function loggedStep<T>(
  options: StepLogOptions,
  body: (log: TelemetryLogger) => Promise<T>,
): Promise<T> {
  const log = createRequestLogger({
    operation: options.operation,
    ...(options.waitUntil ? { waitUntil: options.waitUntil } : {}),
  });
  log.set(options.fields);
  try {
    const result = await body(log);
    log.set({ step: { outcome: "completed" } });
    return result;
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    log.error(createError({ message: "Workflow step failed", why: cause.message, cause }));
    log.set({ step: { outcome: "failed" } });
    throw error;
  } finally {
    log.emit();
  }
}
