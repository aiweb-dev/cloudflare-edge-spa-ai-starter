import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Shimmer,
} from "@cf-ai-spa/ui/ai-elements";
import type { UIMessage } from "@tanstack/ai-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

const textOf = (message: UIMessage) =>
  (message.parts ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.content)
    .join("");

const reasoningOf = (message: UIMessage) =>
  (message.parts ?? [])
    .filter((part) => part.type === "thinking")
    .map((part) => part.content)
    .join("");

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (insecure context or permission): nothing to confirm.
    }
  };
  return (
    <MessageAction label={copied ? "Copied" : "Copy"} onClick={copy} tooltip="Copy">
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
    </MessageAction>
  );
}

export function ChatMessages({
  messages,
  isLoading,
}: {
  messages: readonly UIMessage[];
  isLoading: boolean;
}) {
  const visible = messages.filter((m) => m.role === "user" || m.role === "assistant");
  const last = visible.at(-1);
  // Pending until answer text arrives, even though the assistant message exists from the start
  // (a reasoning model streams reasoning first).
  const pending = isLoading && (last?.role !== "assistant" || textOf(last).length === 0);

  return (
    <>
      {visible.map((message) => {
        const text = textOf(message);
        if (message.role === "user") {
          return (
            <Message key={message.id} from="user">
              <MessageContent>
                <p className="whitespace-pre-wrap">{text}</p>
              </MessageContent>
            </Message>
          );
        }

        const reasoning = reasoningOf(message);
        // An assistant message with nothing to show yet is covered by the pending row.
        if (!text && !reasoning) return null;
        const streaming = isLoading && message === last;
        return (
          <Message key={message.id} from="assistant">
            {reasoning && (
              <Reasoning isStreaming={streaming && !text}>
                <ReasoningTrigger
                  getThinkingMessage={(isStreaming, duration) => (
                    <p>
                      {isStreaming
                        ? "Reasoning..."
                        : duration
                          ? `Thought for ${duration} seconds`
                          : "Thought for a few seconds"}
                    </p>
                  )}
                />
                <ReasoningContent>{reasoning}</ReasoningContent>
              </Reasoning>
            )}
            {text && (
              <MessageContent>
                <MessageResponse isAnimating={streaming}>{text}</MessageResponse>
              </MessageContent>
            )}
            {text && !streaming && (
              <MessageActions>
                <CopyButton text={text} />
              </MessageActions>
            )}
          </Message>
        );
      })}

      {pending && (
        <Message from="assistant">
          <MessageContent>
            <Shimmer duration={1.5}>Thinking...</Shimmer>
          </MessageContent>
        </Message>
      )}
    </>
  );
}
