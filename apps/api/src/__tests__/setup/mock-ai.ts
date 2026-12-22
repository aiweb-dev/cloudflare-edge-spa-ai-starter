import type { ChatMessage } from "@cf-ai-spa/shared";
import type { ChatMiddleware } from "@tanstack/ai";

// Never call real Workers AI in tests. In a test file (see ai.test.ts):
//   vi.mock("@tanstack/ai", (orig) => import("./setup/mock-ai.js").then((m) => m.mockTanstackAi(orig)));
//   vi.resetModules();
//   const { appFetch } = await import("./setup/app.js");
//   const { chatCalls } = await import("./setup/mock-ai.js");
// `chat()` then streams MOCK_REPLY and records its input in `chatCalls`. The reset is
// needed because the pool loads the Worker's modules before the test's mocks exist.
// Requests through SELF are never mocked: SELF runs the pool's own copy of the Worker.
export const chatCalls: {
  systemPrompts?: string[];
  messages: ChatMessage[];
  reasoning?: string;
  adapter?: unknown;
  middleware?: ChatMiddleware[];
}[] = [];
// Set `failWith` to make the next runs fail the way a provider error does.
export const chatBehavior: { failWith?: string } = {};
export const MOCK_REPLY = "Hi there";

export async function mockTanstackAi(importOriginal: <T>() => Promise<T>) {
  const actual = await importOriginal<typeof import("@tanstack/ai")>();
  return {
    ...actual,
    chat: (options: (typeof chatCalls)[number]) => {
      chatCalls.push(options);
      const middleware = options.middleware ?? [];
      const ctx = { model: "mock-model", provider: "mock-provider" } as never;
      if ((options as { stream?: boolean }).stream === false) {
        // Non-streaming run (the agent Workflow): same hooks, resolves to the reply text.
        return (async () => {
          for (const mw of middleware) await mw.onStart?.(ctx);
          if (chatBehavior.failWith) {
            const error = new Error(chatBehavior.failWith);
            for (const mw of middleware) await mw.onError?.(ctx, { error, duration: 5 });
            throw error;
          }
          for (const mw of middleware) {
            await mw.onFinish?.(ctx, {
              finishReason: "stop",
              duration: 10,
              content: MOCK_REPLY,
              usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
            });
          }
          return "```js\nconsole.log(3)\n```";
        })();
      }
      return (async function* () {
        // Drive the middleware hooks the way TanStack AI does.
        for (const mw of middleware) await mw.onStart?.(ctx);
        if (chatBehavior.failWith) {
          const error = new Error(chatBehavior.failWith);
          for (const mw of middleware) await mw.onError?.(ctx, { error, duration: 5 });
          // The engine reports a failed run to the client as a RUN_ERROR chunk.
          yield { type: "RUN_ERROR", message: "The model run failed", timestamp: 0 } as never;
          return;
        }
        const chunk = {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "m1",
          delta: MOCK_REPLY,
          timestamp: 0,
        } as never;
        for (const mw of middleware) await mw.onChunk?.(ctx, chunk);
        yield chunk;
        for (const mw of middleware) {
          await mw.onFinish?.(ctx, {
            finishReason: "stop",
            duration: 10,
            content: MOCK_REPLY,
            usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
          });
        }
      })();
    },
  };
}
