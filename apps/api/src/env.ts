import type { Auth } from "@cf-ai-spa/auth";
import type { AgentTaskParams } from "./workflows/agent-task.js";

export interface Env {
  Bindings: {
    AI: Ai;
    ASSETS: Fetcher;
    DB: D1Database;
    KV: KVNamespace;
    BUCKET: R2Bucket;
    // @feature:agent-tasks:begin
    AGENT_TASK: Workflow<AgentTaskParams>;
    // @feature:agent-tasks:end
    AUTH_RATE_LIMITER: RateLimit;
    AI_RATE_LIMITER: RateLimit;
    // @feature:email:begin
    EMAIL: SendEmail;
    // @feature:email:end
    ENVIRONMENT: "development" | "staging" | "production";
    AI_GATEWAY_ID: string;
    // "on" adds chat content to ai.chat events (privacy: off by default)
    AI_TELEMETRY_CONTENT: "off" | "on";
    // Comma-separated email domains allowed to sign up; empty = open sign-up
    AUTH_ALLOWED_EMAIL_DOMAINS?: string;
    // @feature:email:begin
    // Sender for verification/reset emails; its domain must be onboarded to Email Service.
    // Unset = email verification and password reset are disabled.
    EMAIL_FROM?: string;
    // @feature:email:end
    // Secrets — set with `cf workers secrets update <NAME> --worker <WORKER>`, or in .dev.vars locally
    BETTER_AUTH_SECRET: string;
    BETTER_AUTH_URL: string;
    // Previews only: comma-separated hostnames (wildcards OK) for a per-request base URL
    BETTER_AUTH_ALLOWED_HOSTS?: string;
    // @feature:social-login:begin
    GITHUB_CLIENT_ID?: string;
    GITHUB_CLIENT_SECRET?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    // @feature:social-login:end
  };
  Variables: {
    auth: Auth;
    user: { email: string; id: string };
  };
}

// Durable Object classes, reached through `exports` from cloudflare:workers (ctx.exports)
// instead of env bindings so each Preview gets its own namespaces. Declared here so `exports`
// is typed; `config.check.ts` checks this list against cloudflare.config.ts.
interface DurableClasses {
  Conversation: true;
  // @feature:sandbox:begin
  CodeSandbox: true;
  // @feature:sandbox:end
}
export type DurableNamespaces = keyof DurableClasses;

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./index.js");
      durableNamespaces: DurableNamespaces;
    }
  }
}
