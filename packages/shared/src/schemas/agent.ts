import { z } from "zod";
import { ConversationIdSchema } from "./chat.js";

export const AgentTaskRequestSchema = z.object({
  prompt: z.string().min(1).max(4_000),
  conversationId: ConversationIdSchema.optional(),
});
