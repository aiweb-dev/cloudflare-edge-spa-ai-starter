import { CHAT_SYSTEM_PROMPT } from "@cf-ai-spa/api/prompts";
import { DEFAULT_MODEL, MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";
import { describe, expect, it } from "vitest";
import { parseHistory, runChat } from "../chat-run.ts";
import { ENV, memoryCache, mockFetch } from "./helpers.ts";

describe("runChat", () => {
  it("sends the server-owned system prompt, the user turn and returns the reply", async () => {
    const { fetch, calls } = mockFetch("hello there");
    const result = await runChat({ model: DEFAULT_MODEL }, { prompt: "hi" }, { ...ENV, fetch });

    expect(result.error).toBeUndefined();
    expect(result.output).toBe("hello there");
    expect(calls).toHaveLength(1);
    const { messages } = calls[0]?.body ?? { messages: [] };
    expect(messages[0]).toEqual({ role: "system", content: CHAT_SYSTEM_PROMPT });
    expect(messages.at(-1)).toEqual({ role: "user", content: "hi" });
  });

  it("sends prior turns before the new user message", async () => {
    const { fetch, calls } = mockFetch();
    await runChat(
      { model: DEFAULT_MODEL },
      {
        prompt: "and Durable Objects?",
        history: [
          { role: "user", content: "What is KV?" },
          { role: "assistant", content: "A key-value store." },
        ],
      },
      { ...ENV, fetch },
    );
    const contents = calls[0]?.body.messages.map((m) => m.content);
    expect(contents).toEqual([
      CHAT_SYSTEM_PROMPT,
      "What is KV?",
      "A key-value store.",
      "and Durable Objects?",
    ]);
  });

  it("drops the oldest turns over the context budget and keeps the newest", async () => {
    const { fetch, calls } = mockFetch();
    // User turns are capped at MAX_MESSAGE_CHARS; assistant turns may be long.
    const big = "x".repeat(Math.floor(MAX_CONTEXT_CHARS * 0.6));
    const result = await runChat(
      { model: DEFAULT_MODEL },
      {
        prompt: "latest question",
        history: [
          { role: "user", content: "oldest question" },
          { role: "assistant", content: big },
          { role: "user", content: "middle question" },
          { role: "assistant", content: big },
        ],
      },
      { ...ENV, fetch },
    );
    const contents = calls[0]?.body.messages.map((m) => m.content) ?? [];
    expect(contents).not.toContain("oldest question");
    expect(contents).toContain("middle question");
    expect(contents.at(-1)).toBe("latest question");
    expect(result.metadata).toMatchObject({ turnsTotal: 5, turnsSent: 3 });
  });

  it("sends the reasoning effort and the eval marker in gateway headers", async () => {
    const { fetch, calls } = mockFetch();
    await runChat(
      { model: "@cf/openai/gpt-oss-20b", effort: "high" },
      { prompt: "hi" },
      { ...ENV, fetch },
    );
    const call = calls[0];
    expect(call?.body.reasoning_effort).toBe("high");
    expect(call?.url).toContain("acct");
    const headers = [...(call?.headers ?? [])].map(([k, v]) => `${k}: ${v}`).join("\n");
    expect(headers).toContain("authorization: Bearer token");
    // Gateway metadata is sent as JSON in cf-aig-metadata.
    const metadata = JSON.parse(call?.headers.get("cf-aig-metadata") ?? "{}");
    expect(metadata).toMatchObject({ source: "eval", userId: "eval" });
  });

  it("raw mode sends no system prompt", async () => {
    const { fetch, calls } = mockFetch();
    await runChat({ model: DEFAULT_MODEL, raw: true }, { prompt: "grade this" }, { ...ENV, fetch });
    expect(calls[0]?.body.messages.map((m) => m.role)).toEqual(["user"]);
  });

  it("raw mode passes a JSON message array through, system message included", async () => {
    const { fetch, calls } = mockFetch();
    const grader = JSON.stringify([
      { role: "system", content: "You grade outputs. Reply with JSON." },
      { role: "user", content: "Output: 42\nRubric: is a number" },
    ]);
    await runChat({ model: DEFAULT_MODEL, raw: true }, { prompt: grader }, { ...ENV, fetch });
    expect(calls[0]?.body.messages).toEqual([
      { role: "system", content: "You grade outputs. Reply with JSON." },
      { role: "user", content: "Output: 42\nRubric: is a number" },
    ]);
  });

  it("rejects a model outside the allowlist without a request", async () => {
    const { fetch, calls } = mockFetch();
    const result = await runChat(
      { model: "@cf/some/other-model" },
      { prompt: "hi" },
      { ...ENV, fetch },
    );
    expect(result.error).toContain("@cf/some/other-model");
    expect(calls).toHaveLength(0);
  });

  it("rejects an effort the model does not support without a request", async () => {
    const { fetch, calls } = mockFetch();
    const result = await runChat(
      { model: "@cf/zai-org/glm-4.7-flash", effort: "high" },
      { prompt: "hi" },
      { ...ENV, fetch },
    );
    expect(result.error).toContain("glm-4.7-flash");
    expect(result.error).toContain("high");
    expect(calls).toHaveLength(0);
  });
});

describe("runChat caching", () => {
  it("serves an identical second call from the cache", async () => {
    const { fetch, calls } = mockFetch("first");
    const cache = memoryCache();
    const first = await runChat(
      { model: DEFAULT_MODEL },
      { prompt: "hi" },
      { ...ENV, fetch },
      cache,
    );
    const second = await runChat(
      { model: DEFAULT_MODEL },
      { prompt: "hi" },
      { ...ENV, fetch },
      cache,
    );

    expect(first.cached).toBeUndefined();
    expect(second.cached).toBe(true);
    expect(second.output).toBe("first");
    expect(calls).toHaveLength(1);
  });

  it("misses when the message, model or effort changes", async () => {
    const { fetch, calls } = mockFetch();
    const cache = memoryCache();
    await runChat({ model: DEFAULT_MODEL }, { prompt: "hi" }, { ...ENV, fetch }, cache);
    await runChat({ model: DEFAULT_MODEL }, { prompt: "hi again" }, { ...ENV, fetch }, cache);
    await runChat({ model: "@cf/openai/gpt-oss-20b" }, { prompt: "hi" }, { ...ENV, fetch }, cache);
    await runChat(
      { model: "@cf/openai/gpt-oss-20b", effort: "low" },
      { prompt: "hi" },
      { ...ENV, fetch },
      cache,
    );
    expect(calls).toHaveLength(4);
  });

  it("misses when the system prompt changes (it is part of the key)", async () => {
    const { cacheKey } = await import("../chat-run.ts");
    const base = { model: DEFAULT_MODEL, effort: undefined, raw: false, messages: [] };
    expect(cacheKey({ ...base, systemPrompt: "a" })).not.toBe(
      cacheKey({ ...base, systemPrompt: "b" }),
    );
  });

  it("always fetches when caching is disabled", async () => {
    const { fetch, calls } = mockFetch();
    const cache = memoryCache(false);
    await runChat({ model: DEFAULT_MODEL }, { prompt: "hi" }, { ...ENV, fetch }, cache);
    await runChat({ model: DEFAULT_MODEL }, { prompt: "hi" }, { ...ENV, fetch }, cache);
    expect(calls).toHaveLength(2);
    expect(cache.store.size).toBe(0);
  });

  it("does not cache errors", async () => {
    const failing = (async () => new Response("boom", { status: 500 })) as typeof fetch;
    const cache = memoryCache();
    const result = await runChat(
      { model: DEFAULT_MODEL },
      { prompt: "hi" },
      { ...ENV, fetch: failing },
      cache,
    );
    expect(result.error).toBeDefined();
    expect(cache.store.size).toBe(0);
  });
});

describe("parseHistory", () => {
  const turns = [{ role: "user", content: "hi" }];

  it("accepts an array or its JSON string, and nothing", () => {
    expect(parseHistory(turns)).toEqual(turns);
    expect(parseHistory(JSON.stringify(turns))).toEqual(turns);
    expect(parseHistory(undefined)).toBeUndefined();
    expect(parseHistory("")).toBeUndefined();
  });

  it("rejects malformed history", () => {
    expect(() => parseHistory("{not json")).toThrow();
    expect(() => parseHistory('{"a":1}')).toThrow("array");
  });
});
