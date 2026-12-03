import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Plan, type RunOp } from "./plan.ts";
import { makeFixture, removeFixture, snapshot } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await makeFixture(files);
  roots.push(root);
  return root;
}

test("dry run leaves the directory byte-for-byte unchanged and lists every operation", async () => {
  const root = await fixture({ "a.txt": "one", "dir/b.txt": "two", "keep.txt": "keep" });
  const before = await snapshot(root);

  const plan = new Plan(root);
  plan.write("a.txt", "changed");
  plan.write("new/c.txt", "new file");
  plan.delete("dir");
  plan.run({ command: "echo", args: ["hi"], description: "echo hi" });

  const lines = await plan.describe();
  assert.deepEqual(lines, ["delete  dir", "write   a.txt", "write   new/c.txt", "run     echo hi"]);
  assert.equal(await snapshot(root), before);
});

test("apply performs deletes, writes and runs in that order", async () => {
  const root = await fixture({ "a.txt": "one", "dir/b.txt": "two" });
  const plan = new Plan(root);
  plan.write("a.txt", "changed");
  plan.write("new/c.txt", "new file");
  plan.delete("dir");
  plan.run({ command: "noop", args: [], description: "noop" });

  const ran: RunOp[] = [];
  await plan.apply(async (op) => {
    ran.push(op);
    // Files are already in their final state when commands run.
    assert.equal(await readFile(join(root, "a.txt"), "utf8"), "changed");
  });

  assert.equal(await readFile(join(root, "new/c.txt"), "utf8"), "new file");
  await assert.rejects(access(join(root, "dir")));
  assert.equal(ran.length, 1);
});

test("reads see pending writes and deletes without touching the disk", async () => {
  const root = await fixture({ "a.txt": "one", "dir/b.txt": "two" });
  const plan = new Plan(root);
  assert.equal(await plan.read("a.txt"), "one");
  plan.write("a.txt", "two");
  assert.equal(await plan.read("a.txt"), "two");
  plan.delete("dir");
  assert.equal(await plan.read("dir/b.txt"), undefined);
  assert.equal(await plan.exists("dir/b.txt"), false);
  assert.deepEqual(await plan.list(), ["a.txt"]);
  assert.equal(await readFile(join(root, "a.txt"), "utf8"), "one");
});

test("a write that leaves a file identical is not a change", async () => {
  const root = await fixture({ "a.txt": "same" });
  const plan = new Plan(root);
  plan.write("a.txt", "same");
  assert.equal(await plan.isEmpty(), true);
  assert.deepEqual(await plan.describe(), []);
});

test("deleting something that does not exist is not a change", async () => {
  const root = await fixture({ "a.txt": "x" });
  const plan = new Plan(root);
  plan.delete("missing");
  assert.equal(await plan.isEmpty(), true);
});

test("binary files read as undefined and node_modules is skipped when listing", async () => {
  const root = await fixture({ "text.txt": "hello", "node_modules/x/index.js": "x" });
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(root, "image.bin"), Buffer.from([1, 2, 0, 3]));
  const plan = new Plan(root);
  assert.equal(await plan.read("image.bin"), undefined);
  assert.deepEqual(await plan.list(), ["image.bin", "text.txt"]);
});
