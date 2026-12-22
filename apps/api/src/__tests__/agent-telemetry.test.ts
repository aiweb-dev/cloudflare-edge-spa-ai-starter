import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env.js";

vi.mock("@tanstack/ai", (orig) => import("./setup/mock-ai.js").then((m) => m.mockTanstackAi(orig)));
// The pool loads the Worker's modules before this file's mocks exist; re-import them.
vi.resetModules();
const { generateCode } = await import("../workflows/agent-task.js");
const { loggedStep } = await import("../lib/step-log.js");
const { chatBehavior } = await import("./setup/mock-ai.js");
const { initLogger } = await import("evlog");

const bindings = env as unknown as Env["Bindings"];
const events: Record<string, any>[] = [];
initLogger({
  silent: true,
  env: { service: "api" },
  drain: (ctx) => {
    events.push(ctx.event as Record<string, any>);
  },
});

const fields = (name: string) => ({
  workflow: { instanceId: "wf-1" },
  step: { name },
  user: { id: "u1" },
});

beforeEach(() => {
  events.length = 0;
  delete chatBehavior.failWith;
});

describe("agent-task step events", () => {
  it("emits one generate event carrying the model and usage, with no content", async () => {
    const code = await loggedStep(
      { operation: "agent-task.generate", fields: fields("generate") },
      (log) => generateCode(bindings, "wf-1", "u1", "add 1 and 2 secret-prompt", log),
    );
    expect(code).toBe("console.log(3)");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      operation: "agent-task.generate",
      workflow: { instanceId: "wf-1" },
      step: { name: "generate", outcome: "completed" },
      ai: {
        model: "mock-model",
        outcome: "completed",
        usage: { input: 7, output: 3, total: 10 },
      },
    });
    expect(events[0]?.ai.content).toBeUndefined();
    expect(JSON.stringify(events[0])).not.toContain("secret-prompt");
  });

  it("emits a failed event per attempt when the model call fails", async () => {
    chatBehavior.failWith = "boom";
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(
        loggedStep({ operation: "agent-task.generate", fields: fields("generate") }, (log) =>
          generateCode(bindings, "wf-1", "u1", "x", log),
        ),
      ).rejects.toThrow("boom");
    }
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.step.outcome === "failed" && e.level === "error")).toBe(true);
  });

  it("records a throwing step as failed and rethrows", async () => {
    await expect(
      loggedStep({ operation: "agent-task.execute", fields: fields("execute") }, async () => {
        throw new Error("sandbox exploded");
      }),
    ).rejects.toThrow("sandbox exploded");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      operation: "agent-task.execute",
      workflow: { instanceId: "wf-1" },
      step: { name: "execute", outcome: "failed" },
      level: "error",
    });
  });

  it("emits a completed event for a step that succeeds", async () => {
    const out = await loggedStep(
      { operation: "agent-task.append", fields: fields("append") },
      async () => "ok",
    );
    expect(out).toBe("ok");
    expect(events[0]).toMatchObject({
      operation: "agent-task.append",
      step: { outcome: "completed" },
    });
  });
});
