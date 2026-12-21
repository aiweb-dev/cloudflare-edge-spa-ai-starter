import { exports } from "cloudflare:workers";
import { createChatRoutes } from "@cf-ai-spa/ai-chat";
import { ChatRequestSchema, DEFAULT_MODEL, MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";
import type { ReasoningLevel } from "@tanstack/ai";
import { createCloudflareText } from "@tanstack/ai-cloudflare";
import { conversationName } from "../durable-objects/conversation.js";
import type { Env } from "../env.js";

// Owned by the server: clients cannot send system messages (the schema rejects them).
export const CHAT_SYSTEM_PROMPT =
  "You are a helpful assistant for developers building on Cloudflare. " +
  "Answer concisely in Markdown, with fenced code blocks for code.";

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
