import { validate } from "@cf-ai-spa/hono-kit";
import {
  type AnyTextAdapter,
  type ChatMiddleware,
  chat,
  type ReasoningLevel,
  toHttpResponse,
} from "@tanstack/ai";
import { type Context, type Env, Hono } from "hono";
import type { ZodType } from "zod";
import { fitToBudget, persistAssistantReply } from "./context.js";
import type { ChatRequest, ChatRunInfo, ChatTurn, HistoryStore } from "./types.js";

export interface ChatRoutesOptions<E extends Env, Schema extends ZodType<ChatRequest>> {
  // Validates the request body. The app owns it: size caps, the model allowlist, which wire
  // roles are accepted (client "system" messages should be rejected).
  requestSchema: Schema;
  // Owned by the server; clients can never send one.
  systemPrompt: string;
  // The TanStack AI text adapter for this request, e.g. Workers AI through an AI Gateway with
  // the user id as metadata. Any TanStack AI adapter works.
  adapter: (c: Context<E>, model: string | undefined) => AnyTextAdapter;
  // Reasoning effort for this request, e.g. from `request.forwardedProps.effort`. Omit it (or
  // return undefined) to leave the model's own default.
  reasoning?: (c: Context<E>, request: ChatRequest) => ReasoningLevel | undefined;
  // Most characters of history sent to the model (a sliding window; the newest turn is kept).
  maxContextChars: number;
  // With it, a request carrying `forwardedProps.conversationId` is persisted: the stored
  // history is authoritative and only the client's new turn is used.
  history?: (c: Context<E>, conversationId: string) => HistoryStore;
  // TanStack AI middleware for the run, built per request, e.g. to record usage, timing and
  // the outcome. `run` describes what is about to be sent. When the client cancels the response
  // body the run is aborted, so the middleware's `onAbort` fires. The package never imports a
  // logger: what the middleware does with the run is the app's business.
  middleware?: (c: Context<E>, run: ChatRunInfo) => ChatMiddleware[];
}

// `POST /chat`: streams a reply (TanStack AI over HTTP). Mount it with `.route("/api/ai", ...)`
// after the app's authentication middleware, so `AppType` carries its types to the SPA.
// Pass the app's `Env` as `E` so the accessors above can read the app's bindings and variables.
export function createChatRoutes<E extends Env, Schema extends ZodType<ChatRequest>>(
  options: ChatRoutesOptions<E, Schema>,
) {
  const { requestSchema, systemPrompt, adapter, maxContextChars, history, reasoning, middleware } =
    options;

  return new Hono<E>().post("/chat", validate("json", requestSchema), async (handlerContext) => {
    // Hono normalizes the env type inside handlers, which TypeScript cannot relate back to a
    // generic `E`; the accessors are typed with the app's `E`, so state that once here.
    const c = handlerContext as unknown as Context<E>;
    const request = handlerContext.req.valid("json") as ChatRequest;
    const { messages, forwardedProps } = request;
    const conversationId = forwardedProps?.conversationId;
    const chosen = adapter(c, forwardedProps?.model);
    const level = reasoning?.(c, request);
    // Cancelling the response body aborts this controller, which ends the run through
    // TanStack AI's abort path (`onAbort`, once).
    const abortController = new AbortController();
    const respond = (turns: ChatTurn[], persist?: HistoryStore) => {
      const sent = fitToBudget(turns, maxContextChars);
      const mw = middleware?.(c, {
        ...(conversationId ? { conversationId } : {}),
        ...(forwardedProps?.model ? { requestedModel: forwardedProps.model } : {}),
        ...(level ? { reasoning: level } : {}),
        newTurn: messages.at(-1)?.content ?? "",
        turns: { total: turns.length, sent: sent.length },
      });
      const stream = chat({
        adapter: chosen,
        stream: true,
        // TanStack AI 1.x requires a thread id. It is server-owned, never taken from the client.
        threadId: conversationId ?? crypto.randomUUID(),
        systemPrompts: [systemPrompt],
        messages: sent,
        abortController,
        ...(level ? { reasoning: level } : {}),
        ...(mw?.length ? { middleware: mw } : {}),
      });
      return toHttpResponse(persist ? persistAssistantReply(stream, persist) : stream, {
        abortController,
      });
    };

    if (!conversationId || !history) {
      return respond(messages);
    }

    // With a persisted conversation the stored history is authoritative: only the client's
    // new turn is used, so a client can't rewrite earlier turns. It is saved before
    // streaming, and the assistant reply once it has streamed.
    const store = history(c, conversationId);
    const userTurn = messages.slice(-1);
    const stored = await store.list();
    await store.append(userTurn);
    const turns = [...stored.map(({ role, content }) => ({ role, content })), ...userTurn];
    return respond(turns, store);
  });
}
