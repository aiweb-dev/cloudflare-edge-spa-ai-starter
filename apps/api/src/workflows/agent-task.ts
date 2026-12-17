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

// Durable multi-step agent task: generate code → run it in the user's sandbox →
// optionally record the result in a conversation. Each step is retried
// independently and its result is persisted, so a crash resumes mid-task.
export class AgentTaskWorkflow extends WorkflowEntrypoint<Env["Bindings"], AgentTaskParams> {
  async run(event: WorkflowEvent<AgentTaskParams>, step: WorkflowStep): Promise<AgentTaskOutput> {
    const { userId, prompt, conversationId } = event.payload;

    const code = await step.do(
      "generate code",
      { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" }, timeout: "2 minutes" },
      async () => {
        const adapter = createCloudflareText(DEFAULT_MODEL, {
          binding: this.env.AI,
          gateway: {
            id: this.env.AI_GATEWAY_ID,
            metadata: { userId, environment: this.env.ENVIRONMENT, source: "agent-task" },
            skipCache: true,
          },
        });
        const reply: string | { text: string } = await chat({
          adapter,
          stream: false,
          threadId: event.instanceId,
          systemPrompts: [SYSTEM_PROMPT],
          messages: [{ role: "user", content: prompt }],
        });
        return extractCode(replyText(reply));
      },
    );

    // Not retried: model-generated code may have side effects inside the sandbox.
    const result = await step.do(
      "run in sandbox",
      { timeout: "1 minute" },
      async (): Promise<SandboxResult> => {
        // Copy into a plain object: step results must be serializable, not RPC wrappers.
        const r = await exports.CodeSandbox.getByName(userId).run(code);
        return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode, timedOut: r.timedOut };
      },
    );

    if (conversationId) {
      await step.do("save to conversation", async () => {
        const output = result.timedOut ? result.stderr : result.stdout || result.stderr;
        await exports.Conversation.getByName(conversationName(userId, conversationId)).append([
          { role: "user", content: `[task] ${prompt}` },
          {
            role: "assistant",
            content: `\`\`\`js\n${code}\n\`\`\`\n\nOutput:\n\`\`\`\n${output}\n\`\`\``,
          },
        ]);
      });
    }

    return { code, result };
  }
}
