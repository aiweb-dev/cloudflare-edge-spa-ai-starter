import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseEnvFile } from "./env-file.ts";
import { DEV_VARS } from "./worker-config.ts";

/** Local-only credentials. The seed command refuses to send them anywhere but loopback. */
export const DEV_USER = {
  name: "Dev User",
  email: "dev@example.com",
  password: "dev-password-123",
} as const;

export interface SeedOptions {
  root: string;
}

export interface SeedDeps {
  fetch: typeof fetch;
  say: (text: string) => void;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Creates the development user through the running dev server's real sign-up endpoint, so
 * password hashing and auth hooks behave exactly as in normal sign-up. It is repeatable, and it
 * only ever talks to a loopback origin.
 */
export async function seed(options: SeedOptions, deps: SeedDeps): Promise<number> {
  const envText = await readFile(join(options.root, DEV_VARS), "utf8").catch(() => undefined);
  if (envText === undefined) {
    deps.say(`Cannot seed: ${DEV_VARS} is missing. Run pnpm local:setup first.`);
    return 1;
  }
  const origin = parseEnvFile(envText).get("BETTER_AUTH_URL");
  if (!origin) {
    deps.say(`Cannot seed: BETTER_AUTH_URL is not set in ${DEV_VARS}.`);
    return 1;
  }

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    deps.say(`Cannot seed: BETTER_AUTH_URL is not a valid URL (${origin}).`);
    return 1;
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    deps.say(`Refusing to seed ${url.origin}: only a local dev server (localhost) is allowed.`);
    return 1;
  }

  let response: Response;
  try {
    response = await deps.fetch(new URL("/api/auth/sign-up/email", url.origin), {
      method: "POST",
      // The API runs csrf(), which checks Origin on state-changing requests.
      headers: { "content-type": "application/json", origin: url.origin },
      body: JSON.stringify(DEV_USER),
    });
  } catch {
    deps.say(`Cannot reach ${url.origin}. Start the dev server first: pnpm dev`);
    return 1;
  }

  const body = await response.text();
  if (response.ok) {
    deps.say(
      `Created the dev user.\n  email:    ${DEV_USER.email}\n  password: ${DEV_USER.password}`,
    );
    return 0;
  }
  // Better Auth answers a duplicate email with 422 and code USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL.
  if (!response.ok && /USER_ALREADY_EXISTS/.test(body)) {
    deps.say(`The dev user already exists (${DEV_USER.email}). Nothing to do.`);
    return 0;
  }
  const hint =
    response.status >= 500 ? " The API server may still be starting; wait a moment and retry." : "";
  deps.say(`Sign-up failed with HTTP ${response.status}: ${body.slice(0, 300)}${hint}`);
  return 1;
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({ args: [...argv], options: { dir: { type: "string" } } });
  return seed({ root: values.dir ?? process.cwd() }, { fetch, say: console.log });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    },
  );
}
