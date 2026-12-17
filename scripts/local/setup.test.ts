import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { PLACEHOLDER_SECRET, parseEnvFile } from "./env-file.ts";
import { setup } from "./setup.ts";
import {
  CF_CONFIG,
  D1_ID,
  EXAMPLE,
  fakeRunner,
  makeProject,
  removeProject,
  WRANGLER_CONFIG,
} from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeProject));
});

const SECRET = "s".repeat(44);
const APPLIED = '[\n  { "name": "0001_better_auth.sql", "status": "✅" }\n]\n';
const NOTHING = "[]\n";

const WRANGLER = WRANGLER_CONFIG;
const ENV = "apps/api/.dev.vars";
const EXAMPLE_FILE = "apps/api/.dev.vars.example";
/** A project with the files every setup needs. */
const base = (files: Record<string, string> = {}) => ({
  [EXAMPLE_FILE]: EXAMPLE,
  "apps/api/cloudflare.config.ts": CF_CONFIG,
  ...files,
});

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
  const root = await project(base());
  const { deps: d, calls, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 0);

  const values = parseEnvFile(await readFile(join(root, ENV), "utf8"));
  assert.equal(values.get("BETTER_AUTH_SECRET"), SECRET);
  assert.notEqual(values.get("BETTER_AUTH_SECRET"), PLACEHOLDER_SECRET);
  assert.equal(
    values.get("BETTER_AUTH_URL"),
    "http://localhost:5173",
    "other values are copied as they are",
  );
  assert.equal((await stat(join(root, ENV))).mode & 0o777, 0o600);
  assert.deepEqual(calls, [`pnpm exec cf d1 migrations apply ${D1_ID} --local`]);
  assert.match(said.join("\n"), /Created apps\/api\/\.dev\.vars/);
  assert.match(said.join("\n"), /Applied the local database migrations/);
});

test("an existing .dev.vars is never modified", async () => {
  const mine =
    "BETTER_AUTH_SECRET=my-own-secret-that-is-long-enough-123456\nBETTER_AUTH_URL=http://localhost:5173\n";
  const root = await project(base({ [ENV]: mine }));
  const { deps: d, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 0);
  assert.equal(await readFile(join(root, ENV), "utf8"), mine);
  assert.doesNotMatch(said.join("\n"), /Created apps\/api\/\.dev\.vars/);
});

test("a second run changes nothing and says so", async () => {
  const root = await project(base());
  await setup({ root, dryRun: false }, deps(APPLIED).deps);
  const before = await readFile(join(root, ENV), "utf8");

  const second = deps(NOTHING);
  assert.equal(await setup({ root, dryRun: false }, second.deps), 0);
  assert.equal(await readFile(join(root, ENV), "utf8"), before, "the secret is kept");
  assert.deepEqual(second.said, ["Nothing to do."]);
});

test("a failing migration is reported with a hint and a non-zero exit", async () => {
  const root = await project(base());
  const { deps: d, said } = deps("", 1);
  assert.equal(await setup({ root, dryRun: false }, d), 1);
  assert.match(said.join("\n"), /pnpm install/);
});

test("--dry-run writes nothing and runs nothing", async () => {
  const root = await project(base());
  const { deps: d, calls, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: true }, d), 0);
  await assert.rejects(readFile(join(root, ENV), "utf8"));
  assert.deepEqual(calls, []);
  assert.match(said.join("\n"), /write {3}apps\/api\/\.dev\.vars/);
});

test("without the example file there is nothing to copy from", async () => {
  const root = await project({ "apps/api/cloudflare.config.ts": CF_CONFIG });
  const { deps: d, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 1);
  assert.match(said.join("\n"), /\.dev\.vars\.example is missing/);
});

test("the assets directory cf dev requires is created, and left alone once it exists", async () => {
  const root = await project(base({ "apps/api/wrangler.config.ts": WRANGLER }));
  const first = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, first.deps), 0);
  await stat(join(root, "apps/web/dist"));
  assert.match(first.said.join("\n"), /Created apps\/web\/dist\//);

  const second = deps(NOTHING);
  assert.equal(await setup({ root, dryRun: false }, second.deps), 0);
  assert.deepEqual(second.said, ["Nothing to do."]);
});

test("the assets directory comes from wrangler.config.ts, with a default when it cannot be read", async () => {
  const custom = await project(
    base({ "apps/api/wrangler.config.ts": WRANGLER.replace("../web/dist", "../web/out") }),
  );
  await setup({ root: custom, dryRun: false }, deps(APPLIED).deps);
  await stat(join(custom, "apps/web/out"));

  const none = await project(base());
  await setup({ root: none, dryRun: false }, deps(APPLIED).deps);
  await stat(join(none, "apps/web/dist"));
});

test("--dry-run mentions the assets directory and does not create it", async () => {
  const root = await project(base({ "apps/api/wrangler.config.ts": WRANGLER }));
  const { deps: d, said } = deps(APPLIED);
  await setup({ root, dryRun: true }, d);
  assert.match(said.join("\n"), /create {2}apps\/web\/dist\//);
  await assert.rejects(stat(join(root, "apps/web/dist")));
});

test("without a D1 database id in cloudflare.config.ts nothing runs", async () => {
  const root = await project(base({ "apps/api/cloudflare.config.ts": "export default {};\n" }));
  const { deps: d, calls, said } = deps(APPLIED);
  assert.equal(await setup({ root, dryRun: false }, d), 1);
  assert.deepEqual(calls, []);
  assert.match(said.join("\n"), /Cannot find the D1 database id/);
});
