import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { PLACEHOLDER_SECRET, parseEnvFile } from "./env-file.ts";
import { setup } from "./setup.ts";
import { EXAMPLE, fakeRunner, makeProject, removeProject } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeProject));
});

const SECRET = "s".repeat(44);
const APPLIED = "┌─┐\n│ name │ status │\n│ 0001_better_auth.sql │ ✅ │\n";
const NOTHING = "\n✅ No migrations to apply!\n";

const WRANGLER =
  '{\n  "assets": {\n    "directory": "apps/web/dist",\n    "binding": "ASSETS"\n  }\n}';

async function project(files: Record<string, string>): Promise<string> {
  const root = await makeProject(files);
  roots.push(root);
  return root;
}

function deps(stdout: string, code = 0) {
  const { run, calls } = fakeRunner({ pnpm: { stdout, code } });
  const said: string[] = [];
  return { deps: { run, secret: () => SECRET, say: (t: string) => said.push(t) }, calls, said };
}

test("a fresh project gets .dev.vars with a generated secret and a migrated database", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE });
  const { deps: d, calls, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 0);

  const values = parseEnvFile(await readFile(join(root, ".dev.vars"), "utf8"));
  assert.equal(values.get("BETTER_AUTH_SECRET"), SECRET);
  assert.notEqual(values.get("BETTER_AUTH_SECRET"), PLACEHOLDER_SECRET);
  assert.equal(
    values.get("BETTER_AUTH_URL"),
    "http://localhost:5173",
    "other values are copied as they are",
  );
  assert.equal((await stat(join(root, ".dev.vars"))).mode & 0o777, 0o600);
  assert.deepEqual(calls, ["pnpm exec wrangler d1 migrations apply DB --local"]);
  assert.match(said.join("\n"), /Created \.dev\.vars/);
  assert.match(said.join("\n"), /Applied the local database migrations/);
});

test("an existing .dev.vars is never modified", async () => {
  const mine =
    "BETTER_AUTH_SECRET=my-own-secret-that-is-long-enough-123456\nBETTER_AUTH_URL=http://localhost:5173\n";
  const root = await project({ ".dev.vars.example": EXAMPLE, ".dev.vars": mine });
  const { deps: d, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 0);
  assert.equal(await readFile(join(root, ".dev.vars"), "utf8"), mine);
  assert.doesNotMatch(said.join("\n"), /Created \.dev\.vars/);
});

test("a second run changes nothing and says so", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE });
  await setup({ root, dryRun: false }, deps(APPLIED).deps);
  const before = await readFile(join(root, ".dev.vars"), "utf8");

  const second = deps(NOTHING);
  assert.equal(await setup({ root, dryRun: false }, second.deps), 0);
  assert.equal(await readFile(join(root, ".dev.vars"), "utf8"), before, "the secret is kept");
  assert.deepEqual(second.said, ["Nothing to do."]);
});

test("a failing migration is reported with a hint and a non-zero exit", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE });
  const { deps: d, said } = deps("", 1);
  assert.equal(await setup({ root, dryRun: false }, d), 1);
  assert.match(said.join("\n"), /pnpm install/);
});

test("--dry-run writes nothing and runs nothing", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE });
  const { deps: d, calls, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: true }, d), 0);
  await assert.rejects(readFile(join(root, ".dev.vars"), "utf8"));
  assert.deepEqual(calls, []);
  assert.match(said.join("\n"), /write {3}\.dev\.vars/);
});

test("without the example file there is nothing to copy from", async () => {
  const root = await project({});
  const { deps: d, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 1);
  assert.match(said.join("\n"), /\.dev\.vars\.example is missing/);
});

test("the assets directory wrangler dev requires is created, and left alone once it exists", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE, "wrangler.jsonc": WRANGLER });
  const first = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, first.deps), 0);
  await stat(join(root, "apps/web/dist"));
  assert.match(first.said.join("\n"), /Created apps\/web\/dist\//);

  const second = deps(NOTHING);
  assert.equal(await setup({ root, dryRun: false }, second.deps), 0);
  assert.deepEqual(second.said, ["Nothing to do."]);
});

test("the assets directory comes from wrangler.jsonc, with a default when it cannot be read", async () => {
  const custom = await project({
    ".dev.vars.example": EXAMPLE,
    "wrangler.jsonc": WRANGLER.replace("apps/web/dist", "web/out"),
  });
  await setup({ root: custom, dryRun: false }, deps(APPLIED).deps);
  await stat(join(custom, "web/out"));

  const none = await project({ ".dev.vars.example": EXAMPLE });
  await setup({ root: none, dryRun: false }, deps(APPLIED).deps);
  await stat(join(none, "apps/web/dist"));
});

test("--dry-run mentions the assets directory and does not create it", async () => {
  const root = await project({ ".dev.vars.example": EXAMPLE, "wrangler.jsonc": WRANGLER });
  const { deps: d, said } = deps(APPLIED);
  await setup({ root, dryRun: true }, d);
  assert.match(said.join("\n"), /create {2}apps\/web\/dist\//);
  await assert.rejects(stat(join(root, "apps/web/dist")));
});
