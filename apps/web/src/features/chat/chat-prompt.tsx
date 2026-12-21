import { type AllowedModel, CHAT_MODELS, type EffortLevel } from "@cf-ai-spa/shared";
import {
  Context,
  ContextContent,
  ContextTrigger,
  PromptInput,
  PromptInputFooter,
  type PromptInputMessage,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  type PromptInputStatus,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@cf-ai-spa/ui/ai-elements";

const MODEL_IDS = Object.keys(CHAT_MODELS) as AllowedModel[];

export function ChatPrompt({
  status,
  model,
  effort,
  onModelChange,
  onEffortChange,
  usage,
  onSubmit,
  onStop,
}: {
  status: PromptInputStatus;
  model: AllowedModel;
  effort: EffortLevel | undefined;
  onModelChange: (model: AllowedModel) => void;
  onEffortChange: (effort: EffortLevel) => void;
  usage: { used: number; max: number };
  onSubmit: (message: PromptInputMessage) => void;
  onStop: () => void;
}) {
  const { effortLevels } = CHAT_MODELS[model];
  return (
    <PromptInput onSubmit={onSubmit} status={status}>
      <PromptInputTextarea placeholder="Send a message... (Shift+Enter for new line)" />
      <PromptInputFooter>
        <PromptInputTools>
          <PromptInputSelect value={model} onValueChange={(v) => onModelChange(v as AllowedModel)}>
            <PromptInputSelectTrigger aria-label="Model">
              <PromptInputSelectValue />
            </PromptInputSelectTrigger>
            <PromptInputSelectContent>
              {MODEL_IDS.map((id) => (
                <PromptInputSelectItem key={id} value={id}>
                  {CHAT_MODELS[id].label}
                  {CHAT_MODELS[id].freeTier && (
                    <span className="ml-2 text-muted-foreground text-xs">Free</span>
                  )}
                </PromptInputSelectItem>
              ))}
            </PromptInputSelectContent>
          </PromptInputSelect>
          {effortLevels.length > 0 && effort && (
            <PromptInputSelect
              value={effort}
              onValueChange={(v) => onEffortChange(v as EffortLevel)}
            >
              <PromptInputSelectTrigger aria-label="Reasoning effort">
                <PromptInputSelectValue />
              </PromptInputSelectTrigger>
              <PromptInputSelectContent>
                {effortLevels.map((level) => (
                  <PromptInputSelectItem key={level} value={level}>
                    {`${level[0]?.toUpperCase()}${level.slice(1)} effort`}
                  </PromptInputSelectItem>
                ))}
              </PromptInputSelectContent>
            </PromptInputSelect>
          )}
        </PromptInputTools>
        <div className="flex items-center gap-1">
          <Context max={usage.max} used={usage.used}>
            <ContextTrigger />
            <ContextContent />
          </Context>
          <PromptInputSubmit onStop={onStop} />
        </div>
      </PromptInputFooter>
    </PromptInput>
  );
}
