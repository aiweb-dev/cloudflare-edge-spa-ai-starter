import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type CommandRunner, runCommand } from "./command.ts";
import { PLACEHOLDER_SECRET, parseEnvFile } from "./env-file.ts";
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

export type Status = "ok" | "fail" | "skip";

export interface CheckResult {
  name: string;
  status: Status;
  detail?: string;
  // The command or step that fixes a failure.
  fix?: string;
  // A failed optional check is reported but does not make doctor fail.
  required: boolean;
}

export interface DoctorOptions {
  root: string;
  docker: boolean;
  account: boolean;
}

export interface DoctorDeps {
  run: CommandRunner;
  nodeVersion: string;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
}

const major = (version: string): number => Number.parseInt(version.replace(/^v/, ""), 10);

/** Read-only checks of the local environment. Nothing here changes a file or calls Cloudflare, unless asked. */
export async function runDoctor(options: DoctorOptions, deps: DoctorDeps): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const add = (result: Omit<CheckResult, "required"> & { required?: boolean }): void => {
    results.push({ required: true, ...result });
  };
  const pkg: Record<string, unknown> = await readJson(join(options.root, "package.json")).catch(
    () => ({}),
  );
  const engines = (pkg.engines as { node?: string } | undefined)?.node ?? "";
  const minNode = Number.parseInt(engines.replace(/^[^\d]*/, ""), 10) || 26;

  // Node
  add(
    major(deps.nodeVersion) >= minNode
      ? { name: `Node.js ${deps.nodeVersion}`, status: "ok" }
      : {
          name: "Node.js version",
          status: "fail",
          detail: `found ${deps.nodeVersion}, need >= ${minNode}`,
          fix: `Install Node.js ${minNode} or later (see .node-version).`,
        },
  );

  // pnpm
  const wantedPnpm = String(pkg.packageManager ?? "").match(/^pnpm@(\d+)/)?.[1];
  const pnpm = await deps.run("pnpm", ["--version"], { cwd: options.root });
  if (pnpm.code !== 0) {
    add({
      name: "pnpm",
      status: "fail",
      detail: "not found",
      fix: "Install pnpm: corepack enable && corepack prepare pnpm@latest --activate",
    });
  } else if (wantedPnpm && major(pnpm.stdout.trim()) !== Number(wantedPnpm)) {
    add({
      name: "pnpm version",
      status: "fail",
      detail: `found ${pnpm.stdout.trim()}, this project uses pnpm ${wantedPnpm}`,
      fix: `corepack prepare pnpm@${wantedPnpm} --activate`,
    });
  } else {
    add({ name: `pnpm ${pnpm.stdout.trim()}`, status: "ok" });
  }

  // Dependencies
  const installed = await exists(join(options.root, API_DIR, "node_modules", ".bin", "cf"));
  add(
    installed
      ? { name: "Dependencies installed", status: "ok" }
      : {
          name: "Dependencies installed",
          status: "fail",
          detail: "cf is not installed",
          fix: "pnpm install",
        },
  );

  // Environment file
  const envPath = join(options.root, DEV_VARS);
  const examplePath = join(options.root, DEV_VARS_EXAMPLE);
  if (!(await exists(envPath))) {
    add({
      name: DEV_VARS,
      status: "fail",
      detail: "missing",
      fix: "pnpm local:setup",
    });
  } else {
    const values = parseEnvFile(await readFile(envPath, "utf8"));
    const required = (await exists(examplePath))
      ? [...parseEnvFile(await readFile(examplePath, "utf8")).keys()]
      : ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL"];
    const missing = required.filter((key) => !values.get(key));
    add(
      missing.length === 0
        ? { name: `${DEV_VARS} has every required key`, status: "ok" }
        : {
            name: `${DEV_VARS} keys`,
            status: "fail",
            detail: `missing ${missing.join(", ")}`,
            fix: `Copy the missing keys from ${DEV_VARS_EXAMPLE}.`,
          },
    );
    const secret = values.get("BETTER_AUTH_SECRET");
    if (secret !== undefined && (secret === PLACEHOLDER_SECRET || secret.length < 32)) {
      add({
        name: "BETTER_AUTH_SECRET",
        status: "fail",
        detail:
          secret === PLACEHOLDER_SECRET ? "still the placeholder from the example" : "too short",
        fix: `Set a random value: openssl rand -base64 32 (or delete ${DEV_VARS} and run pnpm local:setup).`,
      });
    } else if (secret !== undefined) {
      add({ name: "BETTER_AUTH_SECRET is set", status: "ok" });
    }
  }

  // Static assets directory: cf dev will not start without it
  const assetsDir = assetsDirectory(
    await readFile(join(options.root, WRANGLER_CONFIG), "utf8").catch(() => undefined),
  );
  add(
    (await exists(join(options.root, assetsDir)))
      ? { name: `${assetsDir}/ exists`, status: "ok" }
      : {
          name: `${assetsDir}/`,
          status: "fail",
          detail: "missing, so cf dev will not start",
          fix: "pnpm local:setup (or pnpm build)",
        },
  );

  // Local database
  const d1Id = localD1Id(
    await readFile(join(options.root, CLOUDFLARE_CONFIG), "utf8").catch(() => undefined),
  );
  if (!installed || d1Id === undefined) {
    add({
      name: "Local database migrated",
      status: "skip",
      detail: installed
        ? `no D1 database id in ${CLOUDFLARE_CONFIG}`
        : "dependencies are not installed",
    });
  } else {
    // Prints a JSON list of the migrations not yet applied.
    const list = await deps.run("pnpm", localMigrations("list", d1Id), {
      cwd: join(options.root, API_DIR),
    });
    add(
      list.code === 0 && list.stdout.trim() === "[]"
        ? { name: "Local database migrated", status: "ok" }
        : {
            name: "Local database migrated",
            status: "fail",
            detail:
              list.code === 0 ? "migrations are pending" : "could not read the migration state",
            fix: "pnpm local:setup",
          },
    );
  }

  // Optional: Docker, only for the container-enabled dev mode
  if (options.docker) {
    const docker = await deps.run("docker", ["info"], { cwd: options.root });
    add(
      docker.code === 0
        ? { name: "Docker is running", status: "ok" }
        : {
            name: "Docker",
            status: "fail",
            detail: "the Docker daemon is not reachable",
            fix: "Start Docker Desktop, then retry. (Plain `pnpm dev` does not need Docker.)",
          },
    );
  } else {
    add({ name: "Docker", status: "skip", detail: "not requested; use --docker" });
  }

  // Optional: Cloudflare login, read-only, only when asked
  if (options.account) {
    const who = await deps.run("pnpm", ["exec", "cf", "auth", "whoami"], {
      cwd: join(options.root, API_DIR),
    });
    const loggedIn = who.code === 0 && /"authenticated"\s*:\s*true/.test(who.stdout);
    add(
      loggedIn
        ? { name: "Logged in to Cloudflare", status: "ok", required: false }
        : {
            name: "Cloudflare login",
            status: "fail",
            detail: "not logged in (needed for chat with Workers AI)",
            fix: "cd apps/api && pnpm exec cf auth login",
            required: false,
          },
    );
  }
  return results;
}

export function formatResults(results: readonly CheckResult[]): string {
  const lines = results.map((r) => {
    const mark =
      r.status === "ok" ? "ok  " : r.status === "skip" ? "skip" : r.required ? "FAIL" : "warn";
    const detail = r.detail ? ` (${r.detail})` : "";
    const fix = r.status === "fail" && r.fix ? `\n        fix: ${r.fix}` : "";
    return `  ${mark}  ${r.name}${detail}${fix}`;
  });
  const failed = results.filter((r) => r.status === "fail" && r.required).length;
  return [
    ...lines,
    "",
    failed === 0 ? "All required checks passed." : `${failed} required check(s) failed.`,
  ].join("\n");
}

/** Required checks that failed decide the exit code; optional ones only warn. */
export function exitCode(results: readonly CheckResult[]): number {
  return results.some((r) => r.status === "fail" && r.required) ? 1 : 0;
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: { docker: { type: "boolean" }, account: { type: "boolean" }, dir: { type: "string" } },
  });
  const results = await runDoctor(
    {
      root: values.dir ?? process.cwd(),
      docker: values.docker === true,
      account: values.account === true,
    },
    { run: runCommand, nodeVersion: process.versions.node },
  );
  console.log(formatResults(results));
  return exitCode(results);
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
