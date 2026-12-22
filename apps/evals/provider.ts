import type {
  ApiProvider,
  CallApiContextParams,
  ProviderOptions,
  ProviderResponse,
} from "promptfoo";
import { cache } from "promptfoo";
import {
  type ChatTurn,
  parseHistory,
  type ResultCache,
  type RunConfig,
  runChat,
} from "./chat-run.ts";
import { gatewayId, missingEnv } from "./check-env.ts";

// promptfoo provider: runs each case through the app's real chat path (chat-run.ts).
//   config: { model, effort?, raw? }   raw = no system prompt/trimming (judge, red-team generator)
//   vars:   history? = prior turns [{ role, content }]; the rendered prompt is the new user turn

// promptfoo's disk cache doesn't apply to custom providers on its own, so back chat-run's
// cache seam with it. `--no-cache` flips isCacheEnabled() off.
const promptfooCache: ResultCache = {
  enabled: () => cache.isCacheEnabled(),
  get: async (key) => (await cache.getCache()).get(`cf-eval:${key}`),
  set: async (key, value) => {
    await (await cache.getCache()).set(`cf-eval:${key}`, value);
  },
};

export default class CfChatProvider implements ApiProvider {
  readonly config: RunConfig;
  label?: string;

  constructor(options: ProviderOptions) {
    const config = (options.config ?? {}) as Partial<RunConfig>;
    this.config = {
      model: config.model ?? "",
      effort: config.effort,
      raw: config.raw,
    };
    if (options.label) this.label = options.label;
  }

  id(): string {
    const { model, effort, raw } = this.config;
    return this.label ?? `cf:${model}${effort ? `:${effort}` : ""}${raw ? ":raw" : ""}`;
  }

  async callApi(prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const missing = missingEnv(process.env);
    if (missing.length > 0)
      return { error: `Missing ${missing.join(", ")} (see apps/evals/.env.example)` };

    let history: ChatTurn[] | undefined;
    try {
      history = parseHistory(context?.vars?.history);
    } catch {
      return { error: "The history var must be a JSON array of { role, content } turns" };
    }

    const result = await runChat(
      this.config,
      { prompt, history },
      {
        accountId: process.env.CLOUDFLARE_ACCOUNT_ID as string,
        apiKey: process.env.CLOUDFLARE_API_TOKEN as string,
        gatewayId: gatewayId(process.env),
      },
      promptfooCache,
    );
    if (result.error !== undefined) return { error: result.error };
    return {
      output: result.output ?? "",
      ...(result.cached ? { cached: true } : {}),
      ...(result.latencyMs !== undefined ? { latencyMs: result.latencyMs } : {}),
      ...(result.tokenUsage ? { tokenUsage: result.tokenUsage } : {}),
      ...(result.metadata ? { metadata: result.metadata } : {}),
    };
  }
}
