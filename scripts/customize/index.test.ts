import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { main } from "./index.ts";
import { captureIo, makeFixture, removeFixture, snapshot } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await makeFixture(files);
  roots.push(root);
  return root;
}

const files = {
  "wrangler.jsonc": '{ "name": "cf-ai-spa" }',
  "README.md": "# CF AI SPA\n",
};

test("renames from flags without prompting", async () => {
  const root = await fixture(files);
  const { io, out } = captureIo();
  const code = await main(["--dir", root, "--name", "acme-chat", "--no-prompt"], io);
  assert.equal(code, 0);
  assert.equal(await readFile(join(root, "wrangler.jsonc"), "utf8"), '{ "name": "acme-chat" }');
  assert.equal(await readFile(join(root, "README.md"), "utf8"), "# Acme Chat\n");
  assert.match(out(), /Renamed to acme-chat/);
});

test("--dry-run prints the changes and leaves the project untouched", async () => {
  const root = await fixture(files);
  const before = await snapshot(root);
  const { io, out } = captureIo();
  const code = await main(["--dir", root, "--name", "acme-chat", "--dry-run"], io);
  assert.equal(code, 0);
  assert.match(out(), /write {3}README\.md/);
  assert.match(out(), /write {3}wrangler\.jsonc/);
  assert.equal(await snapshot(root), before);
});

test("asks for the name when it is not given, re-asking on an invalid answer", async () => {
  const root = await fixture(files);
  const { io, stdin, out } = captureIo();
  stdin.write("bad name\nacme-chat\n");
  const code = await main(["--dir", root], io);
  assert.equal(code, 0);
  assert.match(out(), /may only contain lowercase letters/);
  assert.equal(await readFile(join(root, "wrangler.jsonc"), "utf8"), '{ "name": "acme-chat" }');
});

test("no-prompt mode without a name fails listing the missing flag and changes nothing", async () => {
  const root = await fixture(files);
  const before = await snapshot(root);
  const { io, err } = captureIo();
  const code = await main(["--dir", root, "--no-prompt"], io);
  assert.equal(code, 2);
  assert.match(err(), /--name/);
  assert.equal(await snapshot(root), before);
});

test("an invalid --name fails before anything changes", async () => {
  const root = await fixture(files);
  const before = await snapshot(root);
  const { io, err } = captureIo();
  const code = await main(["--dir", root, "--name", "Bad_Name", "--no-prompt"], io);
  assert.equal(code, 1);
  assert.match(err(), /--name: /);
  assert.equal(await snapshot(root), before);
});

test("a stray occurrence the rename cannot catch fails the run, listing it, and changes nothing", async () => {
  const root = await fixture({
    ...files,
    "notes.md": "line one\nmentions cf ai spa in lowercase\n",
  });
  const before = await snapshot(root);
  const { io, err } = captureIo();
  const code = await main(["--dir", root, "--name", "acme-chat", "--no-prompt"], io);
  assert.equal(code, 1);
  assert.match(err(), /notes\.md:2/);
  assert.equal(await snapshot(root), before);
});

test("a second run with the same name reports nothing to do", async () => {
  const root = await fixture(files);
  await main(["--dir", root, "--name", "acme-chat", "--no-prompt"], captureIo().io);
  const { io, out } = captureIo();
  assert.equal(await main(["--dir", root, "--name", "acme-chat", "--no-prompt"], io), 0);
  assert.match(out(), /Nothing to do\./);
  await assert.doesNotReject(access(join(root, "README.md")));
});

test("--features prints the cascade and plans the removal without touching the project", async () => {
  const root = await fixture({
    ...files,
    "apps/api/src/routes/sandbox.ts": "export const sandboxRoutes = 1;\n",
    "apps/api/src/routes/tasks.ts": "export const taskRoutes = 1;\n",
    "apps/api/src/lib/email.ts": "export const email = 1;\n",
  });
  const before = await snapshot(root);
  const { io, out } = captureIo();
  // Keep everything except the sandbox: agent tasks go with it, because they run code in it.
  const code = await main(
    [
      "--dir",
      root,
      "--name",
      "acme-chat",
      "--features",
      "agent-tasks,email,social-login",
      "--dry-run",
    ],
    io,
  );
  assert.equal(code, 0);
  assert.match(out(), /Removing agent-tasks as well, because it depends on sandbox\./);
  assert.match(out(), /Removing features: sandbox, agent-tasks/);
  assert.match(out(), /delete {2}apps\/api\/src\/routes\/sandbox\.ts/);
  assert.match(out(), /delete {2}apps\/api\/src\/routes\/tasks\.ts/);
  assert.doesNotMatch(out(), /email\.ts/);
  assert.equal(await snapshot(root), before);
});

test("an unknown feature name fails before anything changes", async () => {
  const root = await fixture(files);
  const before = await snapshot(root);
  const { io, err } = captureIo();
  assert.equal(await main(["--dir", root, "--name", "acme-chat", "--features", "ghost"], io), 2);
  assert.match(err(), /Unknown feature "ghost"/);
  assert.equal(await snapshot(root), before);
});
