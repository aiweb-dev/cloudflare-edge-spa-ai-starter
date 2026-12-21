import { z } from "zod";

// Models clients may request. Anything else is rejected, so a caller can't
// opt into a more expensive model than the app intends to pay for.
export const ALLOWED_MODELS = [
  "@cf/zai-org/glm-5.3",
  "@cf/openai/gpt-oss-120b",
  "@cf/openai/gpt-oss-20b",
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
] as const;
export type AllowedModel = (typeof ALLOWED_MODELS)[number];
export const DEFAULT_MODEL: AllowedModel = "@cf/zai-org/glm-5.3";

// Reasoning-effort levels the UI can offer. Declared here (a subset of TanStack AI's
// ReasoningLevel) so this package doesn't depend on @tanstack/ai.
export const EFFORT_LEVELS = ["low", "medium", "high", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export interface ChatModelInfo {
  label: string;
  description: string;
  // True when the model runs on the Workers Free plan (within its daily Neuron allocation);
  // false when it needs Workers Paid or prepaid AI Gateway credits.
  freeTier: boolean;
  // Levels the model accepts; empty for models that don't reason.
  effortLevels: readonly EffortLevel[];
  defaultEffort?: EffortLevel;
}

// Display metadata for every allowed model. The Record type makes a missing entry a type error.
export const CHAT_MODELS: Record<AllowedModel, ChatModelInfo> = {
  "@cf/zai-org/glm-5.3": {
    label: "GLM 5.3",
    description: "Most capable. Reasons before answering.",
    freeTier: false,
    effortLevels: ["low", "high", "max"],
    defaultEffort: "high",
  },
  "@cf/openai/gpt-oss-120b": {
    label: "GPT-OSS 120B",
    description: "OpenAI's open-weight model. Reasons before answering.",
    freeTier: true,
    effortLevels: ["low", "medium", "high"],
    defaultEffort: "medium",
  },
  "@cf/openai/gpt-oss-20b": {
    label: "GPT-OSS 20B",
    description: "Smaller and lower latency than the 120B. Reasons before answering.",
    freeTier: true,
    effortLevels: ["low", "medium", "high"],
    defaultEffort: "medium",
  },
  // Reasons by default; the adapter exposes only on/off, so no effort levels are offered.
  "@cf/google/gemma-4-26b-a4b-it": {
    label: "Gemma 4 26B",
    description: "Google's small, fast open model.",
    freeTier: true,
    effortLevels: [],
  },
  "@cf/zai-org/glm-4.7-flash": {
    label: "GLM 4.7 Flash",
    description: "Fast multilingual model with a previous-generation GLM.",
    freeTier: true,
    effortLevels: [],
  },
};

// Request-size caps. The AI rate limiter counts requests, not tokens, so these bound
// what a single request can cost. ~4 characters per token for English text.
// Longest message a user may send (≈8k tokens).
export const MAX_MESSAGE_CHARS = 32_000;
// Total characters of history sent to the model (≈30k tokens). Older turns beyond
// this are dropped server-side, so long conversations keep working as a sliding window.
// This, not the request size, is what bounds the cost of a turn.
export const MAX_CONTEXT_CHARS = 120_000;
// The client re-sends its whole history (including reasoning/tool messages) every turn,
// so this only bounds parsing work; it's generous so long sessions don't start failing.
export const MAX_WIRE_MESSAGES = 500;

// Client-chosen id; also used in Durable Object names, so keep it to a safe charset.
export const ConversationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAX_MESSAGE_CHARS),
});

// TanStack AI's client sends AG-UI wire messages. Besides user/assistant turns it echoes
// back reasoning, tool and activity messages, which this app doesn't use: they are
// accepted and dropped. "system" is rejected — system prompts are owned by the server.
const WireMessageSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: ChatMessageSchema.shape.content }),
  // Model replies can be longer than user messages, and can be empty (e.g. only
  // reasoning); empty ones are dropped below.
  z.object({
    role: z.literal("assistant"),
    content: z.string().max(MAX_CONTEXT_CHARS).nullish(),
  }),
  z.looseObject({ role: z.enum(["reasoning", "tool", "activity"]) }),
]);

// useChat sends per-session and per-message options in AG-UI `forwardedProps`.
const ForwardedPropsSchema = z
  .object({
    conversationId: ConversationIdSchema.optional(),
    model: z.enum(ALLOWED_MODELS).optional(),
    effort: z.enum(EFFORT_LEVELS).optional(),
  })
  .refine(
    ({ model, effort }) =>
      effort === undefined ||
      (CHAT_MODELS[model ?? DEFAULT_MODEL].effortLevels as readonly string[]).includes(effort),
    { message: "Unsupported reasoning effort for this model", path: ["effort"] },
  );

export const ChatRequestSchema = z.object({
  messages: z
    .array(WireMessageSchema)
    .min(1)
    .max(MAX_WIRE_MESSAGES)
    .transform((messages) =>
      messages.flatMap((m): ChatMessage[] =>
        (m.role === "user" || m.role === "assistant") && m.content
          ? [{ role: m.role, content: m.content }]
          : [],
      ),
    )
    .refine((messages) => messages.at(-1)?.role === "user", {
      message: "The last message must be a user message",
    }),
  forwardedProps: ForwardedPropsSchema.optional(),
});

export const ChatResponseSchema = z.object({
  message: ChatMessageSchema,
  finishReason: z.enum(["stop", "length", "tool_calls"]).optional(),
});

type ChatMessage = z.infer<typeof ChatMessageSchema>;
