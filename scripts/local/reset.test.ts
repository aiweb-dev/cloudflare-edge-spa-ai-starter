import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { reset, STATE_DIR } from "./reset.ts";
import { EXAMPLE, fakeRunner, makeProject, removeProject } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeProject));
});

const WRANGLER =
  '{\n  "assets": {\n    "directory": "apps/web/dist",\n    "binding": "ASSETS"\n  }\n}';
const APPLIED = "│ 0001_better_auth.sql │ ✅ │\n";

async function project(): Promise<string> {
  const root = await makeProject({
    ".dev.vars.example": EXAMPLE,
    ".dev.vars": "BETTER_AUTH_SECRET=keep-me\n",
    "wrangler.jsonc": WRANGLER,
    "apps/web/dist/index.html": "",
    [`${STATE_DIR}/v3/d1/db.sqlite`]: "data",
  });
  roots.push(root);
  return root;
}

function deps() {
  const { run, calls } = fakeRunner({ pnpm: { stdout: APPLIED } });
  const said: string[] = [];
  return { deps: { run, secret: () => "s", say: (t: string) => said.push(t) }, calls, said };
}

const present = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

test("reset removes local state and migrates the database again", async () => {
  const root = await project();
  const { deps: d, calls } = deps();
  assert.equal(await reset({ root, dryRun: false }, d), 0);
  assert.equal(await present(join(root, STATE_DIR)), false);
  assert.ok(calls.some((c) => c.includes("d1 migrations apply DB --local")));
});

test("reset leaves .dev.vars untouched", async () => {
  const root = await project();
  await reset({ root, dryRun: false }, deps().deps);
  assert.equal(await readFile(join(root, ".dev.vars"), "utf8"), "BETTER_AUTH_SECRET=keep-me\n");
});

test("reset with no local state still runs setup", async () => {
  const root = await project();
  await reset({ root, dryRun: false }, deps().deps);
  const { deps: d, calls, said } = deps();
  assert.equal(await reset({ root, dryRun: false }, d), 0);
  assert.ok(said.some((s) => s.includes("No local state")));
  assert.ok(calls.length > 0);
});

test("--dry-run lists what would be removed and deletes nothing", async () => {
  const root = await project();
  const { deps: d, calls, said } = deps();
  assert.equal(await reset({ root, dryRun: true }, d), 0);
  assert.ok(said.some((s) => s.startsWith("remove") && s.includes(STATE_DIR)));
  assert.equal(await present(join(root, STATE_DIR, "v3/d1/db.sqlite")), true);
  assert.deepEqual(calls, []);
});

test("a failing migration after the reset is reported with a non-zero exit", async () => {
  const root = await project();
  const { run } = fakeRunner({ pnpm: { code: 1, stderr: "boom" } });
  const said: string[] = [];
  const code = await reset(
    { root, dryRun: false },
    { run, secret: () => "s", say: (t) => said.push(t) },
  );
  assert.equal(code, 1);
  assert.ok(said.some((s) => s.includes("failed")));
});
