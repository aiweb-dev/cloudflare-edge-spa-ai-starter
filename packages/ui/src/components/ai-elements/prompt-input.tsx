import { ArrowUpIcon, Loader2Icon, SquareIcon } from "lucide-react";
import type { ComponentProps, FormEvent, HTMLAttributes, KeyboardEvent } from "react";
import { createContext, useContext, useState } from "react";
import { cn } from "../../lib/utils.js";
import { Button } from "../button.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";

// Adapted from the ai-elements registry. Left out: attachments, speech input, the command
// menu and the `ai` file-part types. The textarea grows with CSS (`field-sizing`).

export type PromptInputStatus = "ready" | "submitted" | "streaming" | "error";

interface PromptInputContextValue {
  text: string;
  setText: (text: string) => void;
  status: PromptInputStatus;
  submit: () => void;
}

const PromptInputContext = createContext<PromptInputContextValue | null>(null);

const usePromptInput = () => {
  const context = useContext(PromptInputContext);
  if (!context) {
    throw new Error("PromptInput components must be used within <PromptInput>");
  }
  return context;
};

export type PromptInputMessage = { text: string };

export type PromptInputProps = Omit<HTMLAttributes<HTMLFormElement>, "onSubmit"> & {
  // Called with the trimmed text. Never called for empty input or while a reply is in progress.
  onSubmit: (message: PromptInputMessage) => void;
  status?: PromptInputStatus;
};

export const PromptInput = ({
  className,
  onSubmit,
  status = "ready",
  children,
  ...props
}: PromptInputProps) => {
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    onSubmit({ text: trimmed });
    setText("");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  return (
    <PromptInputContext.Provider value={{ text, setText, status, submit }}>
      <form
        className={cn(
          "w-full overflow-hidden rounded-xl border border-border bg-background shadow-sm",
          className,
        )}
        onSubmit={handleSubmit}
        {...props}
      >
        {children}
      </form>
    </PromptInputContext.Provider>
  );
};

export type PromptInputTextareaProps = Omit<
  ComponentProps<"textarea">,
  "value" | "onChange" | "name"
>;

export const PromptInputTextarea = ({
  className,
  placeholder = "What would you like to know?",
  onKeyDown,
  ...props
}: PromptInputTextareaProps) => {
  const { text, setText, submit } = usePromptInput();

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    // Enter sends, Shift+Enter inserts a newline; ignore Enter that confirms an IME composition.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <textarea
      className={cn(
        "field-sizing-content max-h-48 min-h-16 w-full resize-none bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted-foreground",
        className,
      )}
      name="message"
      onChange={(event) => setText(event.currentTarget.value)}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      rows={1}
      value={text}
      {...props}
    />
  );
};

export const PromptInputFooter = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-center justify-between gap-1 p-2", className)} {...props} />
);

export const PromptInputTools = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)} {...props} />
);

export type PromptInputSubmitProps = Omit<ComponentProps<typeof Button>, "type"> & {
  // Called when the button is used as Stop while a reply is streaming.
  onStop?: () => void;
};

export const PromptInputSubmit = ({
  className,
  onStop,
  children,
  disabled,
  ...props
}: PromptInputSubmitProps) => {
  const { status, text } = usePromptInput();
  const streaming = status === "streaming";

  let icon = <ArrowUpIcon className="size-4" />;
  if (status === "submitted") icon = <Loader2Icon className="size-4 animate-spin" />;
  if (streaming) icon = <SquareIcon className="size-4" />;

  return (
    <Button
      aria-label={streaming ? "Stop" : "Send"}
      className={cn("rounded-full", className)}
      // While waiting for the first chunk the reply can't be sent again, but can be stopped.
      disabled={disabled ?? (!streaming && status !== "submitted" && !text.trim())}
      onClick={streaming || status === "submitted" ? () => onStop?.() : undefined}
      size="icon"
      type={streaming || status === "submitted" ? "button" : "submit"}
      {...props}
    >
      {children ?? icon}
    </Button>
  );
};

export const PromptInputSelect = Select;
export const PromptInputSelectValue = SelectValue;
export const PromptInputSelectContent = SelectContent;
export const PromptInputSelectItem = SelectItem;
export const PromptInputSelectTrigger = ({
  className,
  ...props
}: ComponentProps<typeof SelectTrigger>) => <SelectTrigger className={className} {...props} />;
