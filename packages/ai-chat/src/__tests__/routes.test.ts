import type { AnyTextAdapter, ChatMiddleware, ReasoningLevel, StreamChunk } from "@tanstack/ai";
import { type Env, Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createChatRoutes } from "../routes.js";
import type { ChatRunInfo, ChatTurn, HistoryStore } from "../types.js";

// Never call a real model: chat() streams a fixed reply and records its input.
const calls = vi.hoisted(
  () =>
    [] as {
      adapter: unknown;
      systemPrompts?: string[];
      messages: ChatTurn[];
      reasoning?: string;
      middleware?: ChatMiddleware[];
      abortController?: AbortController;
    }[],
);
// When set, the mocked run keeps going after its first chunk until it is aborted.
const behavior = vi.hoisted(() => ({ hang: false }));
vi.mock("@tanstack/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/ai")>()),
  chat: (options: (typeof calls)[number]) => {
    calls.push(options);
    return (async function* (): AsyncGenerator<StreamChunk> {
      yield {
        type: "TEXT_MESSAGE_CONTENT",
        messageId: "m1",
        delta: "Hi there",
        timestamp: 0,
      } as StreamChunk;
      if (behavior.hang) {
        const signal = options.abortController?.signal;
        await new Promise<void>((resolve) => {
          if (signal?.aborted) return resolve();
          signal?.addEventListener("abort", () => resolve(), { once: true });
        });
      }
    })();
  },
}));

const requestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1) }))
    .min(1),
  forwardedProps: z
    .object({
      conversationId: z.string().optional(),
      model: z.string().optional(),
      effort: z.string().optional(),
    })
    .optional(),
});

interface TestEnv extends Env {
  Variables: { userId: string };
}

const ADAPTER = { name: "fake-adapter" } as unknown as AnyTextAdapter;

function memoryStore(initial: ChatTurn[] = []) {
  const turns = [...initial];
  const store: HistoryStore = {
    async list() {
      return [...turns];
    },
    async append(added) {
      turns.push(...added);
    },
  };
  return { turns, store };
}

function buildApp(
  options: {
    history?: HistoryStore;
    maxContextChars?: number;
    withHistory?: boolean;
    withReasoning?: boolean;
    middleware?: (run: ChatRunInfo) => ChatMiddleware[];
  } = {},
) {
  const adapterArgs: (string | undefined)[] = [];
  const historyIds: string[] = [];
  const routes = createChatRoutes<TestEnv, typeof requestSchema>({
    requestSchema,
    systemPrompt: "Be brief.",
    maxContextChars: options.maxContextChars ?? 1000,
    adapter: (c, model) => {
      expect(c.get("userId")).toBe("u1");
      adapterArgs.push(model);
      return ADAPTER;
    },
    ...(options.withReasoning
      ? { reasoning: (_c, req) => req.forwardedProps?.effort as ReasoningLevel | undefined }
      : {}),
    ...(options.middleware ? { middleware: (_c, run) => options.middleware?.(run) ?? [] } : {}),
    ...(options.withHistory === false
      ? {}
      : {
          history: (_c, id) => {
            historyIds.push(id);
            return options.history ?? memoryStore().store;
          },
        }),
  });
  const app = new Hono<TestEnv>()
    .use("*", async (c, next) => {
      c.set("userId", "u1");
      await next();
    })
    .route("/api/ai", routes);
  return { app, adapterArgs, historyIds };
}

const post = (app: Hono<TestEnv>, body: unknown) =>
  app.request("/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const user = (content: string): ChatTurn => ({ role: "user", content });
const assistant = (content: string): ChatTurn => ({ role: "assistant", content });

beforeEach(() => {
  calls.length = 0;
  behavior.hang = false;
});

describe("POST /chat (not persisted)", () => {
  it("streams the reply, with the server's system prompt and the chosen adapter", async () => {
    const { app, adapterArgs } = buildApp();
    const res = await post(app, {
      messages: [user("Hello")],
      forwardedProps: { model: "some-model" },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Hi there");
    expect(adapterArgs).toEqual(["some-model"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.adapter).toBe(ADAPTER);
    expect(calls[0]?.systemPrompts).toEqual(["Be brief."]);
    expect(calls[0]?.messages).toEqual([user("Hello")]);
  });

  it("passes the accessor's reasoning level to chat()", async () => {
    const { app } = buildApp({ withReasoning: true });
    await (
      await post(app, { messages: [user("Hello")], forwardedProps: { effort: "max" } })
    ).text();
    expect(calls[0]?.reasoning).toBe("max");
  });

  it("sends no reasoning when the accessor is omitted or returns nothing", async () => {
    const plain = buildApp();
    await (
      await post(plain.app, { messages: [user("Hello")], forwardedProps: { effort: "max" } })
    ).text();
    const withAccessor = buildApp({ withReasoning: true });
    await (await post(withAccessor.app, { messages: [user("Hello")] })).text();
    expect(calls).toHaveLength(2);
    for (const call of calls) expect("reasoning" in call).toBe(false);
  });

  it("trims the client's history to the budget, keeping the newest turn", async () => {
    const { app } = buildApp({ maxContextChars: 12 });
    await post(app, { messages: [user("aaaaaaaa"), assistant("bbbbbbbb"), user("cccc")] });
    expect(calls[0]?.messages).toEqual([assistant("bbbbbbbb"), user("cccc")]);
  });

  it("answers 400 for a body the schema rejects, without calling the model", async () => {
    const { app } = buildApp();
    const res = await post(app, { messages: [] });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("does not touch the history store without a conversation id", async () => {
    const { app, historyIds } = buildApp();
    await (await post(app, { messages: [user("Hello")] })).text();
    expect(historyIds).toEqual([]);
  });

  it("ignores a conversation id when no history store is configured", async () => {
    const { app } = buildApp({ withHistory: false });
    const res = await post(app, {
      messages: [user("Hello")],
      forwardedProps: { conversationId: "c1" },
    });
    expect(res.status).toBe(200);
    await res.text();
    expect(calls[0]?.messages).toEqual([user("Hello")]);
  });
});

describe("POST /chat (persisted)", () => {
  it("uses the stored history, not the client's earlier turns", async () => {
    const { store, turns } = memoryStore([user("first"), assistant("stored reply")]);
    const { app, historyIds } = buildApp({ history: store });
    const res = await post(app, {
      messages: [user("first"), assistant("FORGED reply"), user("second")],
      forwardedProps: { conversationId: "c1" },
    });
    await res.text();

    expect(historyIds).toEqual(["c1"]);
    expect(calls[0]?.messages).toEqual([user("first"), assistant("stored reply"), user("second")]);
    expect(turns).not.toContainEqual(assistant("FORGED reply"));
  });

  it("saves the user's turn, then the assistant's reply once it has streamed", async () => {
    const { store, turns } = memoryStore();
    const { app } = buildApp({ history: store });
    const res = await post(app, {
      messages: [user("Hello")],
      forwardedProps: { conversationId: "c1" },
    });
    // The reply is saved when the stream completes, i.e. once the body has been read.
    expect(await res.text()).toContain("Hi there");
    expect(turns).toEqual([user("Hello"), assistant("Hi there")]);
  });

  it("trims long stored history to the budget", async () => {
    const { store } = memoryStore([user("aaaaaaaa"), assistant("bbbbbbbb")]);
    const { app } = buildApp({ history: store, maxContextChars: 12 });
    await (
      await post(app, {
        messages: [user("cccc")],
        forwardedProps: { conversationId: "c1" },
      })
    ).text();
    expect(calls[0]?.messages).toEqual([assistant("bbbbbbbb"), user("cccc")]);
  });
});

describe("middleware option", () => {
  const MW: ChatMiddleware = { name: "test-middleware" };

  it("passes no middleware to chat() when the option is omitted", async () => {
    const { app } = buildApp();
    await (await post(app, { messages: [user("Hello")] })).text();
    expect("middleware" in (calls[0] ?? {})).toBe(false);
  });

  it("hands the accessor's middleware to chat()", async () => {
    const { app } = buildApp({ middleware: () => [MW] });
    await (await post(app, { messages: [user("Hello")] })).text();
    expect(calls[0]?.middleware).toEqual([MW]);
  });

  it("describes an untrimmed, unpersisted run", async () => {
    const runs: ChatRunInfo[] = [];
    const { app } = buildApp({
      withReasoning: true,
      middleware: (run) => {
        runs.push(run);
        return [];
      },
    });
    await (
      await post(app, {
        messages: [user("Hello")],
        forwardedProps: { model: "some-model", effort: "low" },
      })
    ).text();
    expect(runs).toEqual([
      {
        requestedModel: "some-model",
        reasoning: "low",
        newTurn: "Hello",
        turns: { total: 1, sent: 1 },
      },
    ]);
  });

  it("reports how many turns were trimmed to the budget", async () => {
    const runs: ChatRunInfo[] = [];
    const { app } = buildApp({
      maxContextChars: 12,
      middleware: (run) => {
        runs.push(run);
        return [];
      },
    });
    await (
      await post(app, { messages: [user("aaaaaaaa"), assistant("bbbbbbbb"), user("cccc")] })
    ).text();
    expect(runs[0]?.turns).toEqual({ total: 3, sent: 2 });
  });

  it("describes a persisted run with the stored history and the conversation id", async () => {
    const runs: ChatRunInfo[] = [];
    const { store } = memoryStore([user("aaaaaaaa"), assistant("bbbbbbbb")]);
    const { app } = buildApp({
      history: store,
      maxContextChars: 12,
      middleware: (run) => {
        runs.push(run);
        return [];
      },
    });
    await (
      await post(app, { messages: [user("cccc")], forwardedProps: { conversationId: "c1" } })
    ).text();
    expect(runs).toEqual([{ conversationId: "c1", newTurn: "cccc", turns: { total: 3, sent: 2 } }]);
  });

  it("aborts the run once when the response body is cancelled", async () => {
    behavior.hang = true;
    const { app } = buildApp();
    const res = await post(app, { messages: [user("Hello")] });
    const controller = calls[0]?.abortController;
    expect(controller).toBeDefined();
    let aborts = 0;
    controller?.signal.addEventListener("abort", () => aborts++);

    const reader = res.body?.getReader();
    await reader?.read();
    expect(controller?.signal.aborted).toBe(false);
    await reader?.cancel();
    await reader?.cancel();

    expect(controller?.signal.aborted).toBe(true);
    expect(aborts).toBe(1);
  });

  it("keeps saving the reply for a persisted conversation", async () => {
    const { store, turns } = memoryStore();
    const { app } = buildApp({ history: store, middleware: () => [MW] });
    await (
      await post(app, { messages: [user("Hello")], forwardedProps: { conversationId: "c1" } })
    ).text();
    expect(turns).toEqual([user("Hello"), assistant("Hi there")]);
  });
});
