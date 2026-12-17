import assert from "node:assert/strict";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type CreateDeps,
  type CreateOptions,
  create,
  nameFromDir,
  spawnInherit,
} from "./create.ts";
import { archiveUrl } from "./template.ts";
import { makeArchive, removeDir, tempDir } from "./test-utils.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(removeDir));
});

async function workspace(): Promise<string> {
  const dir = await tempDir();
  dirs.push(dir);
  return dir;
}

interface Harness {
  deps: CreateDeps;
  said: string[];
  failed: string[];
  ran: { command: string; args: string[]; cwd: string }[];
  urls: string[];
}

function harness(overrides: Partial<CreateDeps> = {}, exitCode = 0): Harness {
  const said: string[] = [];
  const failed: string[] = [];
  const ran: Harness["ran"] = [];
  const urls: string[] = [];
  const archive = makeArchive([
    { path: "repo-v1/package.json", data: "{}" },
    { path: "repo-v1/scripts/customize/index.ts", data: "// customize" },
  ]);
  const deps: CreateDeps = {
    run: async (command, args, { cwd }) => {
      ran.push({ command, args, cwd });
      return exitCode;
    },
    fetch: (async (url: string) => {
      urls.push(String(url));
      return new Response(new Uint8Array(archive));
    }) as typeof fetch,
    nodeVersion: "26.13.1",
    pnpmVersion: async () => "12.6.0",
    version: "1.2.3",
    say: (t) => said.push(t),
    fail: (t) => failed.push(t),
    ...overrides,
  };
  return { deps, said, failed, ran, urls };
}

const base = (dir: string, extra: Partial<CreateOptions> = {}): CreateOptions => ({
  dir,
  name: undefined,
  features: undefined,
  ref: undefined,
  templateDir: undefined,
  noPrompt: true,
  dryRun: false,
  git: true,
  openspec: true,
  install: true,
  ...extra,
});

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

test("a missing pnpm stops everything before a file is written, with install instructions", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness({ pnpmVersion: async () => undefined });
  assert.equal(await create(base(target), h.deps), 1);
  assert.match(h.failed.join("\n"), /pnpm is required[\s\S]*corepack enable/);
  assert.equal(await exists(target), false);
  assert.deepEqual(h.urls, [], "not even a download");
});

test("an unsupported Node stops everything before a file is written", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness({ nodeVersion: "20.13.1" });
  assert.equal(await create(base(target), h.deps), 1);
  assert.match(h.failed.join("\n"), /Node\.js 26 or later is required/);
  assert.equal(await exists(target), false);
});

test("a directory that is not empty is left alone", async () => {
  const target = await workspace();
  await writeFile(join(target, "keep.txt"), "mine");
  const h = harness();
  assert.equal(await create(base(target), h.deps), 1);
  assert.match(h.failed.join("\n"), /not empty/);
  assert.equal(await readFile(join(target, "keep.txt"), "utf8"), "mine");
  assert.deepEqual(h.urls, []);
});

test("by default it fetches the tag matching its own version", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness();
  await create(base(target), h.deps);
  assert.deepEqual(h.urls, [archiveUrl("v1.2.3")]);
});

test("--ref overrides the template tag", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness();
  await create(base(target, { ref: "main" }), h.deps);
  assert.deepEqual(h.urls, [archiveUrl("main")]);
});

test("an unreachable source fails, names the URL and leaves no project behind", async () => {
  const parent = await workspace();
  const target = join(parent, "my-app");
  const h = harness({
    fetch: (async () => {
      throw new Error("getaddrinfo ENOTFOUND codeload.github.com");
    }) as typeof fetch,
  });
  assert.equal(await create(base(target), h.deps), 1);
  assert.match(h.failed.join("\n"), new RegExp(archiveUrl("v1.2.3").replaceAll(".", "\\.")));
  assert.equal(await exists(target), false);
  assert.deepEqual(h.ran, [], "no command ran");
});

test("the flow is: customize with the project name, install, local setup, formatting", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness();
  assert.equal(await create(base(target, { features: "email" }), h.deps), 0);
  const commands = h.ran.map((r) =>
    [r.command === process.execPath ? "node" : r.command, ...r.args].join(" "),
  );
  assert.match(
    commands[0] ?? "",
    /^node scripts\/customize\/index\.ts --dir .*my-app --name my-app --features email --no-prompt$/,
  );
  assert.deepEqual(commands.slice(1), [
    "pnpm install --no-frozen-lockfile",
    "pnpm run local:setup",
    "pnpm run lint:fix",
  ]);
  assert.ok(h.ran.every((r) => r.cwd === target));
  assert.match(h.said.join("\n"), /Nothing was created in your Cloudflare account/);
});

test("--no-install skips install, setup and formatting, and says what to run", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness();
  assert.equal(await create(base(target, { install: false }), h.deps), 0);
  assert.equal(h.ran.length, 1);
  assert.match(h.said.join("\n"), /pnpm install\n {2}pnpm local:setup/);
});

test("flags for git and OpenSpec are passed to the template's scripts", async () => {
  const target = join(await workspace(), "my-app");
  const h = harness();
  await create(base(target, { git: false, openspec: false, install: false }), h.deps);
  assert.ok(h.ran[0]?.args.includes("--no-git"));
  assert.ok(h.ran[0]?.args.includes("--no-openspec"));
});

test("a failing customize removes the project and fails", async () => {
  const parent = await workspace();
  const target = join(parent, "my-app");
  const h = harness({}, 3);
  assert.equal(await create(base(target), h.deps), 3);
  assert.equal(await exists(target), false);
  assert.match(h.failed.join("\n"), /nothing was created/);
});

test("a failing install keeps the project, because it is valid, and says how to continue", async () => {
  const target = join(await workspace(), "my-app");
  let calls = 0;
  const h = harness({
    run: async () => (++calls === 2 ? 1 : 0),
  });
  assert.equal(await create(base(target), h.deps), 1);
  assert.equal(await exists(target), true);
  assert.match(
    h.failed.join("\n"),
    /pnpm install --no-frozen-lockfile` failed[\s\S]*run that command again/,
  );
});

test("--dry-run creates nothing, installs nothing and lists every step", async () => {
  const parent = await workspace();
  const target = join(parent, "my-app");
  const h = harness();
  assert.equal(await create(base(target, { dryRun: true, features: "none" }), h.deps), 0);
  assert.equal(await exists(target), false, "the target directory is not created");

  const customize = h.ran.map((r) => r.args.join(" ")).join("\n");
  assert.match(customize, /--dry-run/);
  assert.doesNotMatch(customize, /install/);
  assert.ok(
    h.ran.every((r) => r.cwd !== target),
    "nothing runs in the project directory",
  );
  const output = h.said.join("\n");
  assert.match(output, /download {2}https:\/\/codeload\.github\.com/);
  assert.match(output, /customize/);
  assert.match(output, /run {7}git init/);
  assert.match(output, /run {7}pnpm install --no-frozen-lockfile/);
});

test("the project name defaults to the directory name when that is a valid name", () => {
  assert.equal(nameFromDir("/work/my-app"), "my-app");
  assert.equal(nameFromDir("acme-chat2"), "acme-chat2");
  assert.equal(nameFromDir("/work/My_App"), undefined);
  assert.equal(nameFromDir("/work/1app"), undefined);
  assert.equal(nameFromDir("/work/a"), undefined);
  assert.equal(nameFromDir("/work/app--x"), undefined);
});

// Uses the real customize scripts from this repository as the template. No network, no install.
test("end to end from a local template: a customized, repository-initialized project", async () => {
  const target = join(await workspace(), "acme-chat");
  const say: string[] = [];
  const deps: CreateDeps = {
    run: spawnInherit,
    fetch,
    nodeVersion: process.versions.node,
    pnpmVersion: async () => "12.6.0",
    version: "0.0.0",
    say: (t) => say.push(t),
    fail: (t) => say.push(t),
  };
  const code = await create(
    base(target, { templateDir: REPO_ROOT, features: "email,social-login", install: false }),
    deps,
  );
  assert.equal(code, 0, say.join("\n"));

  // Customized: renamed, trimmed, reset.
  assert.match(
    await readFile(join(target, "apps/api/cloudflare.config.ts"), "utf8"),
    /worker: "acme-chat",/,
  );
  assert.equal(
    await exists(join(target, "apps/api/src/routes/sandbox.ts")),
    false,
    "sandbox removed",
  );
  assert.equal(await exists(join(target, "apps/api/src/lib/email.ts")), true, "email kept");
  assert.equal(await exists(join(target, "scripts/customize")), false, "tooling removed itself");
  assert.equal(
    await exists(join(target, "packages/create-cf-edge-spa")),
    false,
    "create package not shipped",
  );
  assert.equal(
    await exists(join(target, "openspec/changes/create-starter-cli")),
    false,
    "template planning state removed",
  );
  assert.equal(await exists(join(target, "scripts/local/setup.ts")), true, "local scripts stay");
  await access(join(target, ".git"));
  await mkdir(join(target, "x"), { recursive: true });
});

// No Cloudflare access: an empty home directory (so no wrangler login can be found), no Cloudflare
// variables, and every Cloudflare host refused. The whole flow must still succeed.
test("it works on a machine with no Cloudflare login and never reaches a Cloudflare host", async () => {
  const home = await workspace();
  const target = join(await workspace(), "acme-chat");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    USERPROFILE: home,
  };
  for (const key of Object.keys(env)) if (/^CLOUDFLARE_|^CF_/.test(key)) delete env[key];

  const hosts: string[] = [];
  const guardedFetch = (async (url: string | URL) => {
    const host = new URL(String(url)).hostname;
    hosts.push(host);
    if (/(^|\.)cloudflare\.com$|(^|\.)workers\.dev$/.test(host))
      throw new Error(`blocked: ${host}`);
    throw new Error("no network in this test");
  }) as typeof fetch;

  const say: string[] = [];
  const deps: CreateDeps = {
    run: (command, args, options) => spawnInherit(command, args, { ...options, env }),
    fetch: guardedFetch,
    nodeVersion: process.versions.node,
    pnpmVersion: async () => "12.6.0",
    version: "0.0.0",
    say: (t) => say.push(t),
    fail: (t) => say.push(t),
  };
  const code = await create(base(target, { templateDir: REPO_ROOT, install: false }), deps);
  assert.equal(code, 0, say.join("\n"));
  assert.deepEqual(hosts, [], "a local template needs no network at all");
  assert.equal(await exists(join(home, ".wrangler")), false, "nothing wrote wrangler state");
  assert.match(say.join("\n"), /Nothing was created in your Cloudflare account/);
});

test("--dry-run removes the temporary directory it unpacked the template into", async () => {
  const { readdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const staged = async () =>
    (await readdir(tmpdir())).filter((n) => n.startsWith("create-cf-edge-spa-")).sort();
  const before = await staged();
  const h = harness();
  assert.equal(await create(base(join(await workspace(), "my-app"), { dryRun: true }), h.deps), 0);
  assert.deepEqual(await staged(), before);
});
