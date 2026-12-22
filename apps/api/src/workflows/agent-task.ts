import {
  exports,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { DEFAULT_MODEL } from "@cf-ai-spa/shared";
import { chat } from "@tanstack/ai";
import { createCloudflareText } from "@tanstack/ai-cloudflare";
import type { SandboxResult } from "../durable-objects/code-sandbox.js";
import { conversationName } from "../durable-objects/conversation.js";
import type { Env } from "../env.js";
import { createAiTelemetry, type TelemetryLogger } from "../lib/ai-telemetry.js";
import { loggedStep } from "../lib/step-log.js";

export interface AgentTaskParams {
  userId: string;
  prompt: string;
  conversationId?: string | undefined;
}

export interface AgentTaskOutput {
  code: string;
  result: SandboxResult;
}

const SYSTEM_PROMPT =
  "You write a single self-contained Node.js 24 script that solves the user's task and prints " +
  "the answer with console.log. No network access and no npm packages are available. " +
  "Reply with only one ```js code block.";

// `chat({ stream: false })` resolves to a plain string up to @tanstack/ai 0.70 and to a
// `ChatResult` ({ text, chunks }) from 0.71. Accept both.
export function replyText(result: string | { text: string }): string {
  return typeof result === "string" ? result : result.text;
}

export function extractCode(text: string): string {
  const match = text.match(/```(?:js|javascript|node|ts|typescript)?\s*\n([\s\S]*?)```/);
  return (match?.[1] ?? text).trim();
}

// The generate step: ask the model for a script. The telemetry middleware adds the `ai.*`
// fields to the step's own event instead of emitting a second one.
export async function generateCode(
  env: Env["Bindings"],
  instanceId: string,
  userId: string,
  prompt: string,
  log: TelemetryLogger,
): Promise<string> {
  const adapter = createCloudflareText(DEFAULT_MODEL, {
    binding: env.AI,
    gateway: {
      id: env.AI_GATEWAY_ID,
      metadata: { userId, environment: env.ENVIRONMENT, source: "agent-task" },
      skipCache: true,
    },
  });
  const reply: string | { text: string } = await chat({
    adapter,
    stream: false,
    threadId: instanceId,
    systemPrompts: [SYSTEM_PROMPT],
    messages: [{ role: "user", content: prompt }],
    middleware: [createAiTelemetry({ log, emit: false, captureContent: false })],
  });
  return extractCode(replyText(reply));
}

// Durable multi-step agent task: generate code → run it in the user's sandbox →
// optionally record the result in a conversation. Each step is retried
// independently and its result is persisted, so a crash resumes mid-task.
export class AgentTaskWorkflow extends WorkflowEntrypoint<Env["Bindings"], AgentTaskParams> {
  async run(event: WorkflowEvent<AgentTaskParams>, step: WorkflowStep): Promise<AgentTaskOutput> {
    const { userId, prompt, conversationId } = event.payload;
    const waitUntil = this.ctx.waitUntil.bind(this.ctx);
    // Every step logs one event, joined by the instance id. Content is never captured here:
    // model-generated code can contain anything the user's prompt contained.
    const stepFields = (name: string) => ({
      workflow: { instanceId: event.instanceId },
      step: { name },
      user: { id: userId },
    });

    const code = await step.do(
      "generate code",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" }, timeout: "2 minutes" },
      () =>
        loggedStep(
          { operation: "agent-task.generate", fields: stepFields("generate"), waitUntil },
          (log) => generateCode(this.env, event.instanceId, userId, prompt, log),
        ),
    );

    // Not retried: model-generated code may have side effects inside the sandbox.
    const result = await step.do("run in sandbox", { timeout: "1 minute" }, () =>
      loggedStep(
        { operation: "agent-task.execute", fields: stepFields("execute"), waitUntil },
        async (log): Promise<SandboxResult> => {
          // Copy into a plain object: step results must be serializable, not RPC wrappers.
          const r = await exports.CodeSandbox.getByName(userId).run(code);
          log.set({ sandbox: { exitCode: r.exitCode, timedOut: r.timedOut } });
          return {
            stdout: r.stdout,
            stderr: r.stderr,
            exitCode: r.exitCode,
            timedOut: r.timedOut,
          };
        },
      ),
    );

    if (conversationId) {
      await step.do("save to conversation", () =>
        loggedStep(
          { operation: "agent-task.append", fields: stepFields("append"), waitUntil },
          async () => {
            const output = result.timedOut ? result.stderr : result.stdout || result.stderr;
            await exports.Conversation.getByName(conversationName(userId, conversationId)).append([
              { role: "user", content: `[task] ${prompt}` },
              {
                role: "assistant",
                content: `\`\`\`js\n${code}\n\`\`\`\n\nOutput:\n\`\`\`\n${output}\n\`\`\``,
              },
            ]);
          },
        ),
      );
    }

    return { code, result };
  }
}
