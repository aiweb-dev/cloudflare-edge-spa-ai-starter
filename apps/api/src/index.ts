import { sessionMiddleware as authMiddleware } from "@cf-ai-spa/auth";
import { apiSecurity, byClientIp, byUserId, jsonErrors, rateLimit } from "@cf-ai-spa/hono-kit";
import { Hono } from "hono";
import type { Env } from "./env.js";
import { evlogMiddleware } from "./evlog.js";
import { createAuth } from "./lib/auth.js";
import { aiRoutes } from "./routes/ai.js";
import { authConfigRoutes } from "./routes/auth-config.js";
import { conversationRoutes } from "./routes/conversations.js";
import { healthRoutes } from "./routes/health.js";
import { sandboxRoutes } from "./routes/sandbox.js";
import { taskRoutes } from "./routes/tasks.js";

export { CodeSandbox } from "./durable-objects/code-sandbox.js";
export { Conversation } from "./durable-objects/conversation.js";
export { AgentTaskWorkflow } from "./workflows/agent-task.js";

// Chat requests carry the client's whole history; the schemas cap individual fields.
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const app = new Hono<Env>();

// First, so the wide event covers everything below, including rate-limit and auth rejections.
app.use("/api/*", evlogMiddleware);

// Only /api/* reaches the Worker (run_worker_first); SPA responses get their
// headers from apps/web/public/_headers instead.
app.use("/api/*", ...apiSecurity({ maxBodyBytes: MAX_BODY_BYTES }), async (c, next) => {
  c.set("auth", createAuth(c.env));
  await next();
});

// Brute-force / abuse protection on endpoints that check credentials or send email.
// Better Auth's own limiter is disabled (see lib/auth.ts), so these are the only limits.
for (const path of [
  "/api/auth/sign-*",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/send-verification-email",
]) {
  app.use(path, rateLimit<Env>({ limiter: (c) => c.env.AUTH_RATE_LIMITER, key: byClientIp }));
}

// `/x/*` also matches `/x` in Hono, so register each middleware once. The per-user
// AI limit on the compute routes is applied inside them, only where compute is spent.
app.use(
  "/api/ai/*",
  authMiddleware,
  rateLimit<Env>({ limiter: (c) => c.env.AI_RATE_LIMITER, key: byUserId }),
);
app.use("/api/conversations/*", authMiddleware);
// @feature:sandbox:begin
app.use("/api/sandbox/*", authMiddleware);
// @feature:sandbox:end
// @feature:agent-tasks:begin
app.use("/api/tasks/*", authMiddleware);
// @feature:agent-tasks:end

// Chained so `AppType` carries every route's input and output types for the RPC client.
const routes = app
  // Registered before the Better Auth catch-all so it isn't swallowed by it.
  .route("/api/auth", authConfigRoutes)
  .on(["GET", "POST"], "/api/auth/*", (c) => c.var.auth.handler(c.req.raw))
  .route("/api", healthRoutes)
  .route("/api/ai", aiRoutes)
  // @feature:sandbox:begin
  .route("/api/sandbox", sandboxRoutes)
  // @feature:sandbox:end
  // @feature:agent-tasks:begin
  .route("/api/tasks", taskRoutes)
  // @feature:agent-tasks:end
  // Keep a feature-independent route last: it carries the statement's closing semicolon.
  .route("/api/conversations", conversationRoutes);

jsonErrors(app);

export type AppType = typeof routes;
export default app;
