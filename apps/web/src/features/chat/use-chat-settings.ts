import {
  type AllowedModel,
  CHAT_MODELS,
  DEFAULT_MODEL,
  EFFORT_LEVELS,
  type EffortLevel,
} from "@cf-ai-spa/shared";
import { useCallback, useState } from "react";

const STORAGE_KEY = "chat-settings";

export interface ChatSettings {
  model: AllowedModel;
  effort: EffortLevel | undefined;
}

const isModel = (value: unknown): value is AllowedModel =>
  typeof value === "string" && value in CHAT_MODELS;

const isEffort = (value: unknown): value is EffortLevel =>
  typeof value === "string" && (EFFORT_LEVELS as readonly string[]).includes(value);

// The picked effort must be one the model lists; otherwise use the model's default.
function resolveEffort(model: AllowedModel, effort: unknown): EffortLevel | undefined {
  const { effortLevels, defaultEffort } = CHAT_MODELS[model];
  if (isEffort(effort) && effortLevels.includes(effort)) return effort;
  return effortLevels.length > 0 ? (defaultEffort ?? effortLevels[0]) : undefined;
}

function load(): ChatSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
      model?: unknown;
      effort?: unknown;
    } | null;
    // A stored model that left the allowlist falls back to the default.
    const model = isModel(stored?.model) ? stored.model : DEFAULT_MODEL;
    return { model, effort: resolveEffort(model, stored?.effort) };
  } catch {
    return { model: DEFAULT_MODEL, effort: resolveEffort(DEFAULT_MODEL, undefined) };
  }
}

export function useChatSettings() {
  const [settings, setSettings] = useState<ChatSettings>(load);

  const update = useCallback((next: ChatSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode, quota): the choice just doesn't persist.
    }
  }, []);

  const setModel = useCallback(
    (model: AllowedModel) => update({ model, effort: resolveEffort(model, settings.effort) }),
    [settings.effort, update],
  );
  const setEffort = useCallback(
    (effort: EffortLevel) => update({ model: settings.model, effort }),
    [settings.model, update],
  );

  return { ...settings, setModel, setEffort };
}
