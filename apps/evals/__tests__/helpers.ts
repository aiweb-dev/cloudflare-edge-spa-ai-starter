import type { ResultCache, RunResult } from "../chat-run.ts";

export interface Captured {
  url: string;
  headers: Headers;
  body: {
    model?: string;
    messages: { role: string; content: string }[];
    reasoning_effort?: string | null;
  };
}

function sse(text: string): string {
  const chunk = (delta: object, finish: string | null = null, extra: object = {}) =>
    `data: ${JSON.stringify({
      id: "c1",
      object: "chat.completion.chunk",
      created: 1,
      model: "m",
      choices: [{ index: 0, delta, finish_reason: finish }],
      ...extra,
    })}\n\n`;
  return (
    chunk({ role: "assistant", content: "" }) +
    chunk({ content: text }) +
    chunk({}, "stop", { usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }) +
    "data: [DONE]\n\n"
  );
}

// A fetch that records requests and answers like Workers AI's OpenAI-compatible endpoint.
export function mockFetch(reply = "mock reply") {
  const calls: Captured[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    calls.push({
      url: request.url,
      headers: request.headers,
      body: JSON.parse(await request.text()),
    });
    return new Response(sse(reply), { headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

export function memoryCache(enabled = true): ResultCache & { store: Map<string, RunResult> } {
  const store = new Map<string, RunResult>();
  return {
    store,
    enabled: () => enabled,
    get: async (key) => store.get(key),
    set: async (key, value) => {
      store.set(key, value);
    },
  };
}

export const ENV = { accountId: "acct", apiKey: "token", gatewayId: "gw" };
