import { posix } from "node:path";

/** The Worker package. cloudflare.config.ts, wrangler.config.ts, .dev.vars and local state live here. */
export const API_DIR = "apps/api";
export const CLOUDFLARE_CONFIG = `${API_DIR}/cloudflare.config.ts`;
export const WRANGLER_CONFIG = `${API_DIR}/wrangler.config.ts`;
export const DEV_VARS = `${API_DIR}/.dev.vars`;
export const DEV_VARS_EXAMPLE = `${API_DIR}/.dev.vars.example`;
/** Where `cf dev` and `cf ... --local` keep local D1, KV, R2 and Durable Object data. */
export const STATE_DIR = `${API_DIR}/.cloudflare/state`;

/** The static assets directory the Worker serves, relative to the repository root. */
export function assetsDirectory(wranglerConfig: string | undefined): string {
  const dir = wranglerConfig?.match(/assetsDirectory\s*:\s*"([^"]+)"/)?.[1] ?? "../web/dist";
  return posix.join(API_DIR, dir);
}

/**
 * The D1 database id local dev uses: the first stage's (production's) `d1.id` in
 * cloudflare.config.ts. `cf d1 migrations apply --local` needs it to find the same local
 * database that `cf dev` uses.
 */
export function localD1Id(cloudflareConfig: string | undefined): string | undefined {
  return cloudflareConfig?.match(/d1\s*:\s*\{\s*name\s*:\s*"[^"]*"\s*,\s*id\s*:\s*"([^"]+)"/)?.[1];
}

/** `pnpm` arguments for a local D1 migrations command, run from API_DIR. */
export const localMigrations = (command: "apply" | "list", d1Id: string): string[] => [
  "exec",
  "cf",
  "d1",
  "migrations",
  command,
  d1Id,
  "--local",
];
