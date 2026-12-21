import { env } from "cloudflare:workers";
import { defineEvlog } from "evlog";
import type { Env } from "./env.js";

// The module-scope `env` is typed as the global Cloudflare.Env, which this app doesn't declare.
const { ENVIRONMENT } = env as unknown as Env["Bindings"];
const isDev = ENVIRONMENT === "development";

/**
 * evlog settings for the api Worker, imported by src/evlog.ts. https://evlog.dev/cli/config
 *
 * This file lives in src/ because the composite tsconfig has rootDir "src". The evlog CLI
 * only looks for it at the app root, so `evlog config` / `evlog map` won't see it.
 *
 * There is no drain because workerd can't write to the host filesystem, so evlog's fs drain
 * has nowhere to put `.evlog/logs`. Wide events go to the console instead: `cf dev` prints
 * them, and Workers Logs (`observability` in cloudflare.config.ts) stores them in production.
 *
 * NODE_ENV is unset on Workers, so evlog's NODE_ENV-based defaults are set here from
 * ENVIRONMENT: a pretty tree locally, one JSON line per event elsewhere, and redaction always on.
 */
export default defineEvlog({
  service: "api",
  environment: ENVIRONMENT,
  pretty: isDev,
  redact: true,
});
