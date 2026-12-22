import { bindings, defineConfig, defineContainer, exports } from "cf/config";

// One Worker per stage. `cf deploy` deploys production (`cf-ai-spa`); `cf deploy --mode staging`
// deploys `cf-ai-spa-staging`; `cf previews deploy --mode staging` deploys a Preview of staging.
// Build settings (assets directory, dev server) live in wrangler.config.ts.
//
// Secrets: BETTER_AUTH_SECRET and BETTER_AUTH_URL (required),
// @feature:social-login:begin
// GITHUB_CLIENT_ID/SECRET and GOOGLE_CLIENT_ID/SECRET (optional),
// @feature:social-login:end
// and locally BETTER_AUTH_ALLOWED_HOSTS. They are deliberately not declared with
// bindings.secret(): once any secret is declared, `cf dev` loads only declared keys from
// .dev.vars, which drops the optional ones. Set values per Worker with
// `cf workers secrets update <NAME> --worker <WORKER>` or `--secrets-file` on deploy, and in
// apps/api/.dev.vars locally.

interface Stage {
  worker: string;
  environment: "production" | "staging";
  /** Create in dashboard: AI → AI Gateway. Configure spend limits / rate limits there. */
  aiGatewayId: string;
  /**
   * Create via `cf d1 create --name <name>`, then replace the placeholder id. The placeholders
   * are valid UUIDs because local dev and `cf d1 migrations apply --local` key local data by
   * this id.
   */
  d1: { name: string; id: string };
  /** Create via `cf kv namespaces create --title <title>`, then paste the id. */
  kvId: string;
  /** Create via `cf r2 buckets create --name <bucket>`. */
  bucket: string;
  traceSampling: number;
  /**
   * "on" adds the user's new turn and the reply (each truncated, redacted) to the `ai.chat`
   * event. Off by default: logs then carry metadata only. A per-environment privacy decision.
   */
  aiTelemetryContent: "off" | "on";
  // @feature:evals:begin
  /**
   * OTLP destination names (created in the dashboard: Observability → Destinations) that
   * traces and logs are exported to, e.g. Braintrust. Unset = nothing is exported.
   */
  otlp?: { traces?: string[]; logs?: string[] };
  // @feature:evals:end
  /** Rate limiter namespace ids: any account-unique integer strings, distinct per stage. */
  rateLimits: { auth: string; ai: string };
  // @feature:sandbox:begin
  /** Container application names are account-global. */
  sandbox: string;
  // @feature:sandbox:end
  // @feature:agent-tasks:begin
  /** Workflow names are account-global. */
  agentTask: string;
  // @feature:agent-tasks:end
}

const production: Stage = {
  worker: "cf-ai-spa",
  environment: "production",
  aiGatewayId: "cf-ai-spa-production",
  d1: { name: "cf-ai-spa-db", id: "00000000-0000-4000-8000-000000000001" },
  kvId: "YOUR_KV_NAMESPACE_ID",
  bucket: "cf-ai-spa-bucket",
  traceSampling: 0.1,
  aiTelemetryContent: "off",
  rateLimits: { auth: "1001", ai: "1002" },
  // @feature:sandbox:begin
  sandbox: "cf-ai-spa-sandbox",
  // @feature:sandbox:end
  // @feature:agent-tasks:begin
  agentTask: "cf-ai-spa-agent-task",
  // @feature:agent-tasks:end
};

const staging: Stage = {
  worker: "cf-ai-spa-staging",
  environment: "staging",
  aiGatewayId: "cf-ai-spa-staging",
  d1: { name: "cf-ai-spa-db-staging", id: "00000000-0000-4000-8000-000000000002" },
  kvId: "YOUR_STAGING_KV_NAMESPACE_ID",
  bucket: "cf-ai-spa-bucket-staging",
  // Full trace sampling in staging
  traceSampling: 1,
  aiTelemetryContent: "off",
  rateLimits: { auth: "2001", ai: "2002" },
  // @feature:sandbox:begin
  sandbox: "cf-ai-spa-staging-sandbox",
  // @feature:sandbox:end
  // @feature:agent-tasks:begin
  agentTask: "cf-ai-spa-staging-agent-task",
  // @feature:agent-tasks:end
};

// No --mode (dev, deploy) and the Vitest default ("test") use production's config; local dev
// and tests never reach its remote resources except Workers AI. Any other mode is a typo.
function stageFor(mode: string | undefined): Stage {
  if (mode === "staging") return staging;
  if (mode === undefined || mode === "production" || mode === "test") return production;
  throw new Error(`Unknown mode "${mode}". Use no --mode (production) or --mode staging.`);
}

export default defineConfig(({ mode, isPreview }) => {
  const stage = stageFor(mode);
  // @feature:sandbox:begin
  // Durable Object-managed container (public beta). The DO picks image + size at start();
  // it uses the Cloudflare-managed `cloudflare/debian-trixie` image, so no Dockerfile.
  // Requires the Workers Paid plan. Previews don't support Durable Object-managed containers, so
  // a Preview has the CodeSandbox class without one and /api/sandbox/exec answers 503 there.
  const sandbox = defineContainer({ name: stage.sandbox, schedulingPolicy: "durable-object" });
  // @feature:sandbox:end

  return {
    worker: {
      name: stage.worker,
      compatibilityDate: "2026-09-27",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "src/index.ts",
      observability: {
        enabled: true,
        logs: {
          headSamplingRate: 1,
          // @feature:evals:begin
          ...(stage.otlp?.logs?.length ? { destinations: stage.otlp.logs } : {}),
          // @feature:evals:end
        },
        traces: {
          enabled: true,
          headSamplingRate: stage.traceSampling,
          // @feature:evals:begin
          ...(stage.otlp?.traces?.length ? { destinations: stage.otlp.traces } : {}),
          // @feature:evals:end
        },
        issues: { enabled: true },
      },
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      env: {
        // Overridden locally by .dev.vars (ENVIRONMENT=development)
        ENVIRONMENT: bindings.text(stage.environment),
        AI_GATEWAY_ID: bindings.text(stage.aiGatewayId),
        // "on" captures chat content in `ai.chat` events; see Stage.aiTelemetryContent
        AI_TELEMETRY_CONTENT: bindings.text(stage.aiTelemetryContent),
        // Empty = open sign-up. Comma-separated domains to restrict, e.g. "example.com".
        AUTH_ALLOWED_EMAIL_DOMAINS: bindings.text(""),
        // @feature:email:begin
        // Empty = email verification & password reset disabled. The domain must be onboarded
        // to Email Service.
        EMAIL_FROM: bindings.text(""),
        // @feature:email:end
        // Previews share the stage's D1, KV and R2 (apply migrations to staging before
        // previews). Preview URLs are <preview>-<worker>.<subdomain>.workers.dev; replace
        // YOUR_SUBDOMAIN.
        ...(isPreview && {
          BETTER_AUTH_ALLOWED_HOSTS: bindings.text(`*-${stage.worker}.YOUR_SUBDOMAIN.workers.dev`),
        }),
        // Workers AI + AI Gateway. Workers AI has no local simulation: `dev.remote` makes local
        // dev call the real (billed) service; it needs `cf auth login`.
        AI: bindings.ai({ dev: { remote: true } }),
        DB: bindings.d1(stage.d1),
        KV: bindings.kv({ id: stage.kvId }),
        BUCKET: bindings.r2({ name: stage.bucket }),
        // Per client IP on /api/auth/sign-* and password reset
        AUTH_RATE_LIMITER: bindings.rateLimit({
          namespace: isPreview ? "3001" : stage.rateLimits.auth,
          simple: { limit: 10, period: 60 },
        }),
        // Per user on /api/ai/*
        AI_RATE_LIMITER: bindings.rateLimit({
          namespace: isPreview ? "3002" : stage.rateLimits.ai,
          simple: { limit: 20, period: 60 },
        }),
        // @feature:email:begin
        // Email Service — verification & password-reset emails (sent only when EMAIL_FROM is set)
        EMAIL: bindings.sendEmail({}),
        // @feature:email:end
        // @feature:agent-tasks:begin
        // Previews bind to the stage's deployed Workflow (its code), never their own.
        AGENT_TASK: bindings.workflow({
          name: stage.agentTask,
          worker: stage.worker,
          exportName: "AgentTaskWorkflow",
        }),
        // @feature:agent-tasks:end
        ASSETS: bindings.assets(),
      },
      // Durable Objects are reached through `exports` from cloudflare:workers (ctx.exports),
      // not env bindings, so each Preview gets its own namespaces. A class lifecycle change
      // (create, rename, delete) needs `cf deploy`, not a version upload; keep tombstones
      // (`state: "renamed" | "deleted"`) until a deploy reports them stale.
      exports: {
        // Chat history, SQLite
        Conversation: exports.durableObject({ storage: "sqlite" }),
        // @feature:sandbox:begin
        CodeSandbox: exports.durableObject({
          storage: "sqlite",
          ...(!isPreview && { container: sandbox }),
        }),
        // @feature:sandbox:end
        // @feature:agent-tasks:begin
        ...(!isPreview && {
          AgentTaskWorkflow: exports.workflow({ name: stage.agentTask }),
        }),
        // @feature:agent-tasks:end
      },
    },
    // @feature:sandbox:begin
    containers: isPreview ? [] : [sandbox],
    // @feature:sandbox:end
  };
});
