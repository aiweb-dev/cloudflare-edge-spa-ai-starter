import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@cf-ai-spa/ui";
import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createFileRoute("/docs")({
  component: DocsPage,
});

const stack = [
  "React 19",
  "TanStack Router",
  "TanStack AI",
  "Hono",
  "Vite",
  "Tailwind CSS v4",
  "shadcn/ui",
  "Cloudflare Workers",
  "Workers AI",
  "D1",
  "KV",
  "R2",
  "Biome",
  "Vitest",
];

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-lg border border-border bg-muted p-4 text-sm">
      <code>{children}</code>
    </pre>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-3">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

const toc = [
  ["setup", "Setup"],
  ["develop", "Develop"],
  ["auth", "Authentication"],
  ["ai", "AI and chat"],
  ["deploy", "Deploy"],
  ["stack", "Tech stack"],
] as const;

function DocsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <header className="space-y-3">
        <Badge variant="secondary">Documentation</Badge>
        <h1 className="text-4xl font-bold tracking-tight">Using this starter</h1>
        <p className="text-lg text-muted-foreground">
          One Cloudflare Worker serves the Hono API and this React SPA. Follow these steps to run it
          locally, understand how the pieces fit, and ship it.
        </p>
        <nav aria-label="On this page" className="flex flex-wrap gap-3 text-sm">
          {toc.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-primary underline-offset-4 hover:underline">
              {label}
            </a>
          ))}
        </nav>
      </header>

      <Section id="setup" title="Setup">
        <p className="text-muted-foreground">
          You need Node.js 26+, pnpm 12 and a Cloudflare account (Workers AI is real, even locally).
        </p>
        <Code>{`pnpm install
pnpm approve-builds
pnpm local:setup                      # creates apps/api/.dev.vars + local DB
pnpm --dir apps/api exec cf auth login`}</Code>
        <p className="text-sm text-muted-foreground">
          If something fails, run <code>pnpm local:doctor</code> for a checklist with fixes.
        </p>
      </Section>

      <Section id="develop" title="Develop">
        <Code>{`pnpm dev            # Vite on :5173 + Worker (cf dev) on :8788
pnpm local:seed     # dev@example.com / dev-password-123
pnpm local:reset    # wipe local state (stop dev first)
pnpm test           # Vitest, AI and containers are mocked
pnpm lint && pnpm typecheck`}</Code>
        <p className="text-muted-foreground">
          Open <code>http://localhost:5173</code>. Vite proxies <code>/api/*</code> to the Worker.
          Add pages as files in <code>apps/web/src/routes</code>, and API routes in{" "}
          <code>apps/api/src/routes</code>. The SPA calls the API through the typed <code>api</code>{" "}
          client in <code>apps/web/src/lib/api.ts</code>.
        </p>
      </Section>

      <Section id="auth" title="Authentication">
        <p className="text-muted-foreground">
          Better Auth runs in the Worker with email and password, and sessions in D1. There is no
          auth bypass: sign up at <code>/sign-in</code>. Needed in <code>apps/api/.dev.vars</code>:{" "}
          <code>BETTER_AUTH_SECRET</code> and <code>BETTER_AUTH_URL=http://localhost:5173</code>.
          GitHub and Google login turn on when both their client id and secret are set.
        </p>
      </Section>

      <Section id="ai" title="AI and chat">
        <p className="text-muted-foreground">
          The chat demo streams from Workers AI through AI Gateway using TanStack AI. Model and
          reasoning effort are chosen in the prompt box, and the server only accepts models in the
          allowlist in <code>packages/shared/src/schemas/chat.ts</code>. System prompts stay on the
          server.
        </p>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Heads up: AI calls are billed</CardTitle>
            <CardDescription>
              Locally the <code>AI</code> binding is remote, so chat uses your Cloudflare account.
              Tests never call it.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Sign in first: chat requests are rate limited per user.
          </CardContent>
        </Card>
      </Section>

      <Section id="deploy" title="Deploy">
        <p className="text-muted-foreground">
          Create the D1 database, KV namespace and R2 bucket, replace the placeholder ids in{" "}
          <code>apps/api/cloudflare.config.ts</code>, set secrets, then deploy.
        </p>
        <Code>{`pnpm --dir apps/api exec cf d1 create --name cf-ai-spa-db
pnpm --dir apps/api exec cf kv namespaces create --title cf-ai-spa-kv
pnpm --dir apps/api exec cf r2 buckets create --name cf-ai-spa-bucket

pnpm deploy            # production
pnpm deploy:staging    # staging`}</Code>
        <p className="text-sm text-muted-foreground">
          The full runbook is <code>docs/go-live.md</code> in the repository. Use the{" "}
          <code>cf</code> CLI, not Wrangler.
        </p>
      </Section>

      <Section id="stack" title="Tech stack">
        <div className="flex flex-wrap gap-2">
          {stack.map((tech) => (
            <Badge key={tech} variant="outline" className="text-sm">
              {tech}
            </Badge>
          ))}
        </div>
      </Section>
    </div>
  );
}
