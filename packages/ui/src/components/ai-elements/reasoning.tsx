import { BrainIcon, ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../collapsible.js";
import { MessageResponse } from "./message.js";
import { Shimmer } from "./shimmer.js";

interface ReasoningContextValue {
  isStreaming: boolean;
  isOpen: boolean;
  duration: number | undefined;
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

const useReasoning = () => {
  const context = useContext(ReasoningContext);
  if (!context) {
    throw new Error("Reasoning components must be used within <Reasoning>");
  }
  return context;
};

export type ReasoningProps = Omit<ComponentProps<typeof Collapsible>, "open" | "onOpenChange"> & {
  // True while the model is still reasoning (before the answer starts). The block opens
  // while streaming and collapses once it ends.
  isStreaming?: boolean;
};

// Adapted from the ai-elements registry: no `ai` types, no controllable-state dependency.
export const Reasoning = memo(
  ({ className, isStreaming = false, children, ...props }: ReasoningProps) => {
    const [isOpen, setIsOpen] = useState(isStreaming);
    const [duration, setDuration] = useState<number | undefined>(undefined);
    const startedAt = useRef<number | null>(null);

    useEffect(() => {
      if (isStreaming) {
        startedAt.current ??= Date.now();
        setIsOpen(true);
      } else if (startedAt.current !== null) {
        setDuration(Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)));
        startedAt.current = null;
        setIsOpen(false);
      }
    }, [isStreaming]);

    return (
      <ReasoningContext.Provider value={{ isStreaming, isOpen, duration }}>
        <Collapsible
          className={cn("not-prose mb-2", className)}
          onOpenChange={setIsOpen}
          open={isOpen}
          {...props}
        >
          {children}
        </Collapsible>
      </ReasoningContext.Provider>
    );
  },
);

export type ReasoningTriggerProps = ComponentProps<typeof CollapsibleTrigger> & {
  getThinkingMessage?: (isStreaming: boolean, duration?: number) => ReactNode;
};

const defaultThinkingMessage = (isStreaming: boolean, duration?: number) => {
  if (isStreaming) return <Shimmer duration={1}>Thinking...</Shimmer>;
  if (duration === undefined) return <p>Thought for a few seconds</p>;
  return <p>Thought for {duration} seconds</p>;
};

export const ReasoningTrigger = memo(
  ({
    className,
    children,
    getThinkingMessage = defaultThinkingMessage,
    ...props
  }: ReasoningTriggerProps) => {
    const { isStreaming, isOpen, duration } = useReasoning();
    return (
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-2 text-muted-foreground text-sm transition-colors hover:text-foreground",
          className,
        )}
        {...props}
      >
        {children ?? (
          <>
            <BrainIcon className="size-4" />
            {getThinkingMessage(isStreaming, duration)}
            <ChevronDownIcon
              className={cn("size-4 transition-transform", isOpen ? "rotate-180" : "rotate-0")}
            />
          </>
        )}
      </CollapsibleTrigger>
    );
  },
);

export type ReasoningContentProps = Omit<ComponentProps<typeof CollapsibleContent>, "children"> & {
  children: string;
};

export const ReasoningContent = memo(({ className, children, ...props }: ReasoningContentProps) => (
  <CollapsibleContent
    className={cn(
      "mt-3 text-muted-foreground text-sm outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
      className,
    )}
    {...props}
  >
    <MessageResponse>{children}</MessageResponse>
  </CollapsibleContent>
));

Reasoning.displayName = "Reasoning";
ReasoningTrigger.displayName = "ReasoningTrigger";
ReasoningContent.displayName = "ReasoningContent";
