import type { ReasoningLevel } from "@tanstack/ai";

// One turn of a conversation as the model sees it. System prompts are never turns: the
// server owns them and passes them separately.
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

// What `createChatRoutes` needs from a validated request body. The app's request schema may
// carry more (and does the allowlisting of `model`); its output must be assignable to this.
// The last message is the user's new turn (the schema should guarantee it).
export interface ChatRequest {
  messages: ChatTurn[];
  forwardedProps?:
    | {
        conversationId?: string | undefined;
        // Per-message options from `useChat`. The app's schema allowlists both.
        model?: string | undefined;
        effort?: string | undefined;
      }
    | undefined;
}

// Durable conversation history, e.g. a Durable Object per user and conversation.
export interface HistoryStore {
  list(): Promise<ChatTurn[]>;
  append(turns: ChatTurn[]): Promise<void>;
}

// What the app's `middleware` accessor learns about a run before it starts.
export interface ChatRunInfo {
  conversationId?: string;
  // `forwardedProps.model` as the client sent it (already allowlisted by the schema).
  requestedModel?: string;
  reasoning?: ReasoningLevel;
  // The user's new turn, for apps that opt in to recording content. Never the history.
  newTurn: string;
  // History turns available vs. turns that fit the context budget (the rest were trimmed).
  turns: { total: number; sent: number };
}
