import { createHash } from "node:crypto";
import { fitToBudget } from "@cf-ai-spa/ai-chat";
import { CHAT_SYSTEM_PROMPT } from "@cf-ai-spa/api/prompts";
import { ChatRequestSchema, MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";
import { type AnyTextAdapter, chat, type ReasoningLevel } from "@tanstack/ai";
import { createCloudflareText } from "@tanstack/ai-cloudflare";

// Runs one eval case through the same path /api/ai/chat uses: ChatRequestSchema validation,
// fitToBudget() trimming, the server-owned system prompt and the TanStack AI Cloudflare adapter.
// The only difference is REST (account id + token) instead of the Worker's AI binding, which
// is what lets it run in Node. No promptfoo imports here, so it is unit-testable offline.

export interface EvalEnv {
  accountId: string;
  apiKey: string;
  gatewayId: string;
  // Test seam: replaces the network.
  fetch?: typeof fetch;
}

export interface RunConfig {
  model: string;
  effort?: string | undefined;
  // Judge and red-team generator mode: not the chat app. No server system prompt, no
  // trimming, and the prompt may be a JSON array of chat messages (promptfoo's graders send
  // one, with a system message), which is passed through.
  raw?: boolean | undefined;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RunResult {
  output?: string;
  error?: string;
  cached?: boolean;
  latencyMs?: number;
  tokenUsage?: { total?: number; prompt?: number; completion?: number };
  metadata?: Record<string, unknown>;
}

// Disk-cache seam; the promptfoo provider backs it with promptfoo's cache.
export interface ResultCache {
  enabled(): boolean;
  get(key: string): Promise<RunResult | undefined>;
  set(key: string, value: RunResult): Promise<void>;
}

export function cacheKey(parts: {
  model: string;
  effort: string | undefined;
  raw: boolean;
  systemPrompt: string | null;
  messages: ChatTurn[];
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        parts.model,
        parts.effort ?? null,
        parts.raw,
        parts.systemPrompt,
        parts.messages,
      ]),
    )
    .digest("hex");
}

interface UsageLike {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

// Pulls what's available out of the run's chunks without depending on exact chunk types.
function inspectChunks(chunks: unknown[]): { usage?: RunResult["tokenUsage"]; reasoning: string } {
  let reasoning = "";
  let usage: RunResult["tokenUsage"];
  for (const raw of chunks) {
    const chunk = raw as { type?: string; delta?: string; usage?: UsageLike };
    if (chunk.type === "REASONING_MESSAGE_CONTENT" && typeof chunk.delta === "string") {
      reasoning += chunk.delta;
    }
    if (chunk.usage && !Array.isArray(chunk.usage)) {
      usage = {
        ...(chunk.usage.totalTokens !== undefined ? { total: chunk.usage.totalTokens } : {}),
        ...(chunk.usage.promptTokens !== undefined ? { prompt: chunk.usage.promptTokens } : {}),
        ...(chunk.usage.completionTokens !== undefined
          ? { completion: chunk.usage.completionTokens }
          : {}),
      };
    }
  }
  return { ...(usage ? { usage } : {}), reasoning };
}

// promptfoo's model-graded assertions and red-team plugins send `[{ role, content }, ...]` as
// the prompt text. In raw mode that array is used as the conversation: system messages become
// system prompts, the rest turns. Anything else is a single user message.
function rawConversation(prompt: string): { system: string[]; turns: ChatTurn[] } {
  try {
    const parsed: unknown = JSON.parse(prompt);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(
        (m) =>
          m &&
          typeof m === "object" &&
          ["system", "user", "assistant"].includes((m as { role?: string }).role ?? "") &&
          typeof (m as { content?: unknown }).content === "string",
      )
    ) {
      const messages = parsed as { role: string; content: string }[];
      const turns = messages.filter((m) => m.role !== "system") as ChatTurn[];
      if (turns.at(-1)?.role === "user") {
        return {
          system: messages.filter((m) => m.role === "system").map((m) => m.content),
          turns,
        };
      }
    }
  } catch {
    // not JSON: a plain prompt
  }
  return { system: [], turns: [{ role: "user", content: prompt }] };
}

// `history` arrives as an array (from a YAML case) or as a JSON string (promptfoo's dynamic
// var files must return a string). Throws on malformed JSON.
export function parseHistory(value: unknown): ChatTurn[] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(parsed)) throw new Error("history must be an array");
  return parsed as ChatTurn[];
}

export async function runChat(
  config: RunConfig,
  input: { prompt: string; history?: ChatTurn[] | undefined },
  env: EvalEnv,
  cache?: ResultCache,
): Promise<RunResult> {
  const raw = config.raw ?? false;

  // Same validation as the chat API: allowlisted model, effort the model supports.
  const parsed = ChatRequestSchema.safeParse({
    messages: [...(input.history ?? []), { role: "user", content: input.prompt }],
    forwardedProps: {
      model: config.model,
      ...(config.effort ? { effort: config.effort } : {}),
    },
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`);
    return {
      error: `Invalid eval configuration for model "${config.model}"${
        config.effort ? ` with effort "${config.effort}"` : ""
      }: ${issues.join("; ")}`,
    };
  }

  let messages: ChatTurn[];
  let systemPrompts: string[];
  if (raw) {
    const conversation = rawConversation(input.prompt);
    messages = conversation.turns;
    systemPrompts = conversation.system;
  } else {
    messages = fitToBudget(parsed.data.messages, MAX_CONTEXT_CHARS);
    systemPrompts = [CHAT_SYSTEM_PROMPT];
  }
  const key = cacheKey({
    model: config.model,
    effort: config.effort,
    raw,
    systemPrompt: systemPrompts.length ? systemPrompts.join("\n\n") : null,
    messages,
  });

  const useCache = cache?.enabled() ?? false;
  if (cache && useCache) {
    const hit = await cache.get(key);
    if (hit) return { ...hit, cached: true };
  }

  // Typed as AnyTextAdapter like the chat route does: the model is a runtime value here, so
  // per-model reasoning types don't apply.
  const adapter: AnyTextAdapter = createCloudflareText(
    config.model as Parameters<typeof createCloudflareText>[0],
    {
      accountId: env.accountId,
      apiKey: env.apiKey,
      // userId keeps eval spend in its own per-user bucket of the gateway's spend limits.
      gateway: {
        id: env.gatewayId,
        metadata: { source: "eval", userId: "eval" },
        skipCache: true,
      },
      ...(env.fetch ? { fetch: env.fetch } : {}),
    },
  );

  const started = Date.now();
  try {
    const result = await chat({
      adapter,
      stream: false,
      threadId: crypto.randomUUID(),
      ...(systemPrompts.length ? { systemPrompts } : {}),
      messages,
      ...(config.effort ? { reasoning: config.effort as ReasoningLevel } : {}),
    });
    const text = typeof result === "string" ? result : result.text;
    const { usage, reasoning } = inspectChunks(typeof result === "string" ? [] : result.chunks);
    const out: RunResult = {
      output: text,
      latencyMs: Date.now() - started,
      ...(usage ? { tokenUsage: usage } : {}),
      metadata: {
        model: config.model,
        effort: config.effort ?? null,
        turnsSent: messages.length,
        turnsTotal: parsed.data.messages.length,
        ...(reasoning ? { reasoning } : {}),
      },
    };
    if (cache && useCache) await cache.set(key, out);
    return out;
  } catch (err) {
    // Errors are never cached.
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
