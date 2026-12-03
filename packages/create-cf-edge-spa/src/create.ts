import { spawn } from "node:child_process";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { checkNode, checkPnpm } from "./prerequisites.ts";
import { archiveUrl, defaultRef, stageTemplate } from "./template.ts";

export interface CreateOptions {
  dir: string;
  name: string | undefined;
  features: string | undefined;
  ref: string | undefined;
  templateDir: string | undefined;
  noPrompt: boolean;
  dryRun: boolean;
  git: boolean;
  openspec: boolean;
  install: boolean;
}

export interface RunOptions {
  cwd: string;
  /** The environment for the command; the process environment when omitted. */
  env?: NodeJS.ProcessEnv;
}

export interface CreateDeps {
  /** Runs a command with the terminal attached. Resolves to its exit code. */
  run: (command: string, args: string[], options: RunOptions) => Promise<number>;
  fetch: typeof fetch;
  nodeVersion: string;
  /** The installed pnpm version, or undefined when pnpm is not available. */
  pnpmVersion: () => Promise<string | undefined>;
  /** This package's own version, which names the template release it fetches. */
  version: string;
  say: (text: string) => void;
  fail: (text: string) => void;
}

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** The directory name as a project name, when it is a valid one; otherwise the scripts ask. */
export function nameFromDir(dir: string): string | undefined {
  const base = basename(resolve(dir));
  return NAME.test(base) && base.length >= 2 && base.length <= 44 ? base : undefined;
}

export function spawnInherit(
  command: string,
  args: string[],
  { cwd, env }: RunOptions,
): Promise<number> {
  return new Promise((resolveCode) => {
    const child = spawn(command, args, { cwd, env: env ?? process.env, stdio: "inherit" });
    child.on("error", () => resolveCode(127));
    child.on("close", (code) => resolveCode(code ?? 1));
  });
}

async function isEmptyOrMissing(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).length === 0;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw err;
  }
}

function customizeArgs(options: CreateOptions, projectDir: string, extra: string[] = []): string[] {
  const name = options.name ?? nameFromDir(options.dir);
  return [
    "scripts/customize/index.ts",
    "--dir",
    projectDir,
    ...(name ? ["--name", name] : []),
    ...(options.features ? ["--features", options.features] : []),
    ...(options.noPrompt ? ["--no-prompt"] : []),
    ...(options.git ? [] : ["--no-git"]),
    ...(options.openspec ? [] : ["--no-openspec"]),
    ...extra,
  ];
}

/**
 * Creates a project: fetch a pinned release of the template, run the template's own customize
 * script, install dependencies and set up local development. It never touches a Cloudflare
 * account: nothing here logs in, creates a resource, sets a remote secret or deploys.
 */
export async function create(options: CreateOptions, deps: CreateDeps): Promise<number> {
  const problems = [checkNode(deps.nodeVersion), checkPnpm(await deps.pnpmVersion())].filter(
    (problem) => problem !== undefined,
  );
  if (problems.length > 0) {
    for (const problem of problems) deps.fail(`${problem.message}\n  ${problem.hint}`);
    return 1;
  }

  const target = resolve(options.dir);
  if (!(await isEmptyOrMissing(target))) {
    deps.fail(
      `${target} already exists and is not empty. Choose another directory, or empty this one.`,
    );
    return 1;
  }

  const ref = options.ref ?? defaultRef(deps.version);
  const source = options.templateDir
    ? `the local template at ${resolve(options.templateDir)}`
    : `${archiveUrl(ref)}`;

  if (options.dryRun) return dryRun(options, deps, target, source);

  // Stage first: if the download or unpacking fails, no project directory exists at all.
  deps.say(`Fetching the template from ${source}`);
  let staging: string;
  try {
    staging = await stageTemplate({
      ref: options.ref,
      templateDir: options.templateDir,
      version: deps.version,
      fetch: deps.fetch,
    });
  } catch (err) {
    deps.fail((err as Error).message);
    return 1;
  }

  const existed = await readdir(target).then(
    () => true,
    () => false,
  );
  try {
    await mkdir(target, { recursive: true });
    await cp(staging, target, { recursive: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }

  const cleanUp = async (): Promise<void> => {
    if (existed) {
      for (const entry of await readdir(target))
        await rm(join(target, entry), { recursive: true, force: true });
    } else {
      await rm(target, { recursive: true, force: true });
    }
  };

  const customized = await deps.run(process.execPath, customizeArgs(options, target), {
    cwd: target,
  });
  if (customized !== 0) {
    await cleanUp();
    deps.fail("Customizing the template failed, so nothing was created.");
    return customized;
  }

  if (options.install) {
    const steps: [string, string[]][] = [
      ["pnpm", ["install", "--no-frozen-lockfile"]],
      ["pnpm", ["run", "local:setup"]],
      // Removing a feature can leave a file formatted differently from what Biome would write.
      ["pnpm", ["run", "lint:fix"]],
    ];
    for (const [command, args] of steps) {
      const code = await deps.run(command, args, { cwd: target });
      if (code !== 0) {
        deps.fail(
          `\`${command} ${args.join(" ")}\` failed (exit code ${code}). The project was created in ${target}; fix the problem and run that command again.`,
        );
        return code;
      }
    }
  }

  const relative = options.dir;
  deps.say(
    [
      "",
      `Created ${relative}.`,
      "",
      "Next:",
      `  cd ${relative}`,
      ...(options.install ? [] : ["  pnpm install", "  pnpm local:setup"]),
      "  pnpm dev",
      "",
      "Nothing was created in your Cloudflare account. When you are ready to deploy (resources,",
      "AI Gateways, secrets), follow docs/go-live.md.",
    ].join("\n"),
  );
  return 0;
}

async function dryRun(
  options: CreateOptions,
  deps: CreateDeps,
  target: string,
  source: string,
): Promise<number> {
  deps.say(`Dry run: nothing will be created in ${target}.\n`);
  deps.say(`download  ${source}`);
  // To show what the template's own scripts would rename and remove, unpack into a temporary
  // directory outside the project, ask them for their plan, and delete the directory again.
  let staging: string | undefined;
  try {
    staging = await stageTemplate({
      ref: options.ref,
      templateDir: options.templateDir,
      version: deps.version,
      fetch: deps.fetch,
    });
    deps.say(`unpack    into ${target}`);
    deps.say("customize (the template's own plan follows)");
    const code = await deps.run(
      process.execPath,
      customizeArgs(options, staging, ["--dry-run", "--no-git"]),
      {
        cwd: staging,
      },
    );
    if (code !== 0) return code;
  } catch (err) {
    deps.fail((err as Error).message);
    return 1;
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
  }
  if (options.git) deps.say("run       git init");
  if (options.install) {
    deps.say("run       pnpm install --no-frozen-lockfile");
    deps.say("run       pnpm run local:setup");
    deps.say("run       pnpm run lint:fix");
  }
  return 0;
}
