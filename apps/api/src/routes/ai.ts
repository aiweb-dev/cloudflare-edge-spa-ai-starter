import { exports } from "cloudflare:workers";
import { createChatRoutes } from "@cf-ai-spa/ai-chat";
import { ChatRequestSchema, DEFAULT_MODEL, MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";
import type { ReasoningLevel } from "@tanstack/ai";
import { createCloudflareText } from "@tanstack/ai-cloudflare";
import { createRequestLogger } from "evlog";
import { getLogger } from "evlog/hono";
import { conversationName } from "../durable-objects/conversation.js";
import type { Env } from "../env.js";
import { createAiTelemetry } from "../lib/ai-telemetry.js";
import { CHAT_SYSTEM_PROMPT } from "../prompts.js";

// Owned by the server (see ../prompts.ts); re-exported for tests.
export { CHAT_SYSTEM_PROMPT };

// The chat route itself (validation, context trimming, streaming, persistence) comes from
// @cf-ai-spa/ai-chat; this app supplies the prompt, the model, the gateway and the history.
export const aiRoutes = createChatRoutes<Env, typeof ChatRequestSchema>({
  requestSchema: ChatRequestSchema,
  systemPrompt: CHAT_SYSTEM_PROMPT,
  maxContextChars: MAX_CONTEXT_CHARS,
  // Routed through this environment's AI Gateway. The user id goes in gateway metadata so
  // spend limits and log filters can be scoped per user. Chat prompts are effectively never
  // identical, so caching is skipped.
  adapter: (c, model) => {
    const { id: userId } = c.var.user;
    return createCloudflareText(model ?? DEFAULT_MODEL, {
      binding: c.env.AI,
      gateway: {
        id: c.env.AI_GATEWAY_ID,
        metadata: { userId, environment: c.env.ENVIRONMENT },
        skipCache: true,
      },
      defaultHeaders: { "x-session-affinity": userId },
    });
  },
  // Reasoning effort travels in forwardedProps; the schema checked it against the model's levels.
  reasoning: (_c, req) => req.forwardedProps?.effort as ReasoningLevel | undefined,
  // One `ai.chat` wide event per run. The reply streams after this handler returns, and the
  // request event is already emitted by then, so the run gets its own logger (registered with
  // waitUntil so the drain finishes) linked to the request event by `_parentRequestId`.
  middleware: (c, run) => {
    const log = createRequestLogger({
      operation: "ai.chat",
      waitUntil: c.executionCtx.waitUntil.bind(c.executionCtx),
    });
    const parentRequestId = getLogger()?.getContext().requestId;
    log.set({
      ...(typeof parentRequestId === "string" ? { _parentRequestId: parentRequestId } : {}),
      user: { id: c.var.user.id },
      ...(run.conversationId ? { conversation: { id: run.conversationId } } : {}),
    });
    return [
      createAiTelemetry({
        log,
        captureContent: c.env.AI_TELEMETRY_CONTENT === "on",
        input: run.newTurn,
        fields: {
          ...(run.reasoning ? { effort: run.reasoning } : {}),
          turns: {
            total: run.turns.total,
            sent: run.turns.sent,
            trimmed: run.turns.total - run.turns.sent,
          },
        },
      }),
    ];
  },
  // One Conversation Durable Object per user and conversation holds the persisted history.
  history: (c, conversationId) => {
    const conversation = exports.Conversation.getByName(
      conversationName(c.var.user.id, conversationId),
    );
    return {
      list: () => conversation.list(),
      append: (turns) => conversation.append(turns),
    };
  },
});
