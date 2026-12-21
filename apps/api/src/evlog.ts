import { initLogger, toLoggerConfig, toMiddlewareOptions } from "evlog";
import { evlog } from "evlog/hono";
import config from "./evlog.config.js";

initLogger(toLoggerConfig(config));

/** Registered once in index.ts, before the other `/api/*` middleware, so every API request emits one wide event. */
export const evlogMiddleware = evlog(toMiddlewareOptions(config));
