import { toLoggerConfig, toMiddlewareOptions } from "evlog";
import { evlog } from "evlog/hono";
import { initWorkersLogger } from "evlog/workers";
import config from "./evlog.config.js";

// The Workers variant, so request loggers created outside the Hono middleware (AI run events,
// Workflow steps) emit through this same global configuration.
initWorkersLogger(toLoggerConfig(config));

/** Registered once in index.ts, before the other `/api/*` middleware, so every API request emits one wide event. */
export const evlogMiddleware = evlog(toMiddlewareOptions(config));
