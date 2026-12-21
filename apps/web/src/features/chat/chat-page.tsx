import { CHAT_MODELS } from "@cf-ai-spa/shared";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
  type PromptInputMessage,
  Suggestion,
  Suggestions,
} from "@cf-ai-spa/ui/ai-elements";
import { fetchHttpStream, useChat } from "@tanstack/ai-react";
import { MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { ChatMessages } from "./chat-messages";
import { ChatPrompt } from "./chat-prompt";
import { contextUsage } from "./context-usage";
import { useChatSettings } from "./use-chat-settings";

const suggestions = [
  "How do Workers differ from serverless?",
  "Query a D1 database in TypeScript",
  "Edge computing benefits for AI",
  "Design a KV caching strategy",
];

export function ChatPage() {
  // One server-side Conversation (Durable Object) per visit to this page; the API
  // persists each turn under the signed-in user's id + this conversation id.
  const [conversationId] = useState(() => crypto.randomUUID());
  const { model, effort, setModel, setEffort } = useChatSettings();

  const { messages, sendMessage, stop, isLoading, status, error } = useChat({
    connection: fetchHttpStream("/api/ai/chat"),
    // Required by TanStack AI 1.x. The server ignores it and derives its own thread id.
    threadId: conversationId,
    forwardedProps: { conversationId },
  });

  // Model and effort are sent with every message, so a change applies to the next one.
  // The server validates both against its allowlist.
  const send = (content: string) =>
    sendMessage(content, { body: { model, ...(effort ? { effort } : {}) } });

  const handleSubmit = ({ text }: PromptInputMessage) => {
    void send(text);
  };

  const isEmpty = messages.length === 0;

  return (
    <div className="flex h-[calc(100vh-5rem)] flex-col">
      <Conversation className="min-h-0 flex-1">
        <ConversationContent className="mx-auto max-w-3xl">
          {isEmpty && !isLoading && (
            <ConversationEmptyState
              title="Chat with Workers AI"
              description={`Powered by ${CHAT_MODELS[model].label} running on Cloudflare's edge network. Ask anything about code, architecture, or Cloudflare.`}
              icon={<MessageSquareIcon className="size-8" />}
            >
              <Suggestions className="justify-center">
                {suggestions.map((s) => (
                  <Suggestion key={s} suggestion={s} onClick={(text) => void send(text)} />
                ))}
              </Suggestions>
            </ConversationEmptyState>
          )}

          <ChatMessages isLoading={isLoading} messages={messages} />
        </ConversationContent>

        <ConversationScrollButton />
      </Conversation>

      {error && (
        <div className="mx-4 mb-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          Failed to send message. Check that the API is running and you're authenticated.
        </div>
      )}

      <div className="mx-auto w-full max-w-3xl p-4">
        <ChatPrompt
          effort={effort}
          model={model}
          onEffortChange={setEffort}
          onModelChange={setModel}
          onStop={stop}
          onSubmit={handleSubmit}
          status={status}
          usage={contextUsage(messages)}
        />
      </div>
    </div>
  );
}
