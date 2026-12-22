import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Runs before every billed eval command: fail with a clear message instead of a model error
// halfway through a run. Credentials come from apps/evals/.env or the process environment,
// never from apps/api/.dev.vars (the Worker's secrets stay out of the eval runner).

export const REQUIRED_ENV = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"] as const;

export function missingEnv(env: Record<string, string | undefined>): string[] {
  return REQUIRED_ENV.filter((name) => !env[name]);
}

export function gatewayId(env: Record<string, string | undefined>): string {
  return env.AI_GATEWAY_ID || "default";
}

function main(): number {
  const dir = dirname(fileURLToPath(import.meta.url));
  const envFile = join(dir, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const missing = missingEnv(process.env);
  if (missing.length === 0) return 0;
  console.error(
    `Missing ${missing.join(" and ")}. Set ${missing.length > 1 ? "them" : "it"} in apps/evals/.env ` +
      "(copy apps/evals/.env.example) or in your shell. " +
      "Evals call real, billed Workers AI through AI Gateway and don't read apps/api/.dev.vars.",
  );
  return 1;
}

if (import.meta.main) process.exit(main());
