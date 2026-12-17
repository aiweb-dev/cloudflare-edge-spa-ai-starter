import { randomBytes } from "node:crypto";
import { access, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCommand } from "./command.ts";
import { type SetupDeps, setup } from "./setup.ts";

/** Where wrangler dev and the Vite plugin keep local D1, KV, R2 and Durable Object data. */
export const STATE_DIR = ".wrangler/state";

export interface ResetOptions {
  root: string;
  dryRun: boolean;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Throws away local binding data and rebuilds the schema by running first-run setup again.
 * It never touches `.dev.vars` and never calls Cloudflare. Stop the dev server first: deleting
 * state under a running workerd can leave it inconsistent.
 */
export async function reset(options: ResetOptions, deps: SetupDeps): Promise<number> {
  const stateDir = join(options.root, STATE_DIR);
  const hasState = await exists(stateDir);

  if (options.dryRun) {
    deps.say(hasState ? `remove  ${STATE_DIR}/` : `skip    ${STATE_DIR}/ (nothing to remove)`);
    return setup({ root: options.root, dryRun: true }, deps);
  }

  if (hasState) {
    deps.say(`Removing ${STATE_DIR}/ (stop pnpm dev first if it is running).`);
    await rm(stateDir, { recursive: true, force: true });
  } else {
    deps.say(`No local state at ${STATE_DIR}/.`);
  }
  return setup({ root: options.root, dryRun: false }, deps);
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: { "dry-run": { type: "boolean" }, dir: { type: "string" } },
  });
  return reset(
    { root: values.dir ?? process.cwd(), dryRun: values["dry-run"] === true },
    { run: runCommand, secret: () => randomBytes(32).toString("base64"), say: console.log },
  );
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
