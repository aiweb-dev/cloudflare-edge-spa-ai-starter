import { randomBytes } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type CommandRunner, runCommand } from "./command.ts";
import { setEnvValue } from "./env-file.ts";
import {
  API_DIR,
  assetsDirectory,
  CLOUDFLARE_CONFIG,
  DEV_VARS,
  DEV_VARS_EXAMPLE,
  localD1Id,
  localMigrations,
  WRANGLER_CONFIG,
} from "./worker-config.ts";

export interface SetupOptions {
  root: string;
  dryRun: boolean;
}

export interface SetupDeps {
  run: CommandRunner;
  secret: () => string;
  say: (text: string) => void;
}

/** True when `cf d1 migrations apply` printed a non-empty JSON list of applied migrations. */
function appliedAny(stdout: string): boolean {
  try {
    const applied: unknown = JSON.parse(stdout);
    return Array.isArray(applied) && applied.length > 0;
  } catch {
    return false;
  }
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
 * First-run local setup: create `apps/api/.dev.vars` from the example with a generated auth secret, then
 * apply the local D1 migrations. It never calls the Cloudflare API, never overwrites an existing
 * environment file, and a second run changes nothing.
 */
export async function setup(options: SetupOptions, deps: SetupDeps): Promise<number> {
  const envPath = join(options.root, DEV_VARS);
  const examplePath = join(options.root, DEV_VARS_EXAMPLE);
  const hasEnv = await exists(envPath);

  if (!hasEnv && !(await exists(examplePath))) {
    deps.say(`Cannot create ${DEV_VARS}: ${DEV_VARS_EXAMPLE} is missing.`);
    return 1;
  }

  const d1Id = localD1Id(
    await readFile(join(options.root, CLOUDFLARE_CONFIG), "utf8").catch(() => undefined),
  );
  if (d1Id === undefined) {
    deps.say(`Cannot find the D1 database id (d1: { name, id }) in ${CLOUDFLARE_CONFIG}.`);
    return 1;
  }
  const migrate = localMigrations("apply", d1Id);

  // `cf dev` refuses to start when the assets directory is missing, and a fresh checkout has
  // none, because it is build output. The dev server only needs it to exist.
  const assetsDir = assetsDirectory(
    await readFile(join(options.root, WRANGLER_CONFIG), "utf8").catch(() => undefined),
  );
  const hasAssets = await exists(join(options.root, assetsDir));

  if (options.dryRun) {
    if (!hasAssets) deps.say(`create  ${assetsDir}/ (cf dev needs the assets directory to exist)`);
    deps.say(
      hasEnv
        ? `keep    ${DEV_VARS} (already exists)`
        : `write   ${DEV_VARS} (from the example, with a generated BETTER_AUTH_SECRET)`,
    );
    deps.say(`run     pnpm ${migrate.join(" ")} (in ${API_DIR})`);
    return 0;
  }

  let created = false;
  if (!hasEnv) {
    const example = await readFile(examplePath, "utf8");
    // 0600: the file holds a secret.
    await writeFile(envPath, setEnvValue(example, "BETTER_AUTH_SECRET", deps.secret()), {
      mode: 0o600,
    });
    created = true;
  }

  if (!hasAssets) await mkdir(join(options.root, assetsDir), { recursive: true });

  const migration = await deps.run("pnpm", migrate, { cwd: join(options.root, API_DIR) });
  if (migration.code !== 0) {
    deps.say(
      `Applying the local migrations failed (exit code ${migration.code}). Did you run pnpm install?\n${migration.stderr || migration.stdout}`.trim(),
    );
    return 1;
  }
  const migrated = appliedAny(migration.stdout);

  if (created) deps.say(`Created ${DEV_VARS} with a generated BETTER_AUTH_SECRET.`);
  if (!hasAssets) deps.say(`Created ${assetsDir}/, which cf dev needs (the web build fills it).`);
  if (migrated) deps.say("Applied the local database migrations.");
  if (!created && !migrated && hasAssets) deps.say("Nothing to do.");
  else deps.say("Next: pnpm dev (then sign up at http://localhost:5173/sign-in).");
  return 0;
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: { "dry-run": { type: "boolean" }, dir: { type: "string" } },
  });
  return setup(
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
