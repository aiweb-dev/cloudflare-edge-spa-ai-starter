import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { afterEach, test } from "node:test";
import { isTemplateSource, normalizeRemote } from "./guard.ts";
import { main } from "./index.ts";
import { TEMPLATE } from "./template.ts";
import { captureIo, makeFixture, removeFixture } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

async function gitFixture(origin: string | undefined): Promise<string> {
  const root = await makeFixture({ "a.txt": "x" });
  roots.push(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  if (origin) execFileSync("git", ["remote", "add", "origin", origin], { cwd: root });
  return root;
}

test("remote URLs normalize to owner/repo", () => {
  assert.equal(normalizeRemote("git@github.com:Some-Org/My-Repo.git"), "some-org/my-repo");
  assert.equal(normalizeRemote("https://github.com/Some-Org/My-Repo"), "some-org/my-repo");
  assert.equal(normalizeRemote("https://github.com/Some-Org/My-Repo.git\n"), "some-org/my-repo");
  assert.equal(normalizeRemote("nonsense"), undefined);
});

test("a checkout whose origin is the template is recognized", async () => {
  const root = await gitFixture(`git@github.com:${TEMPLATE.repo}.git`);
  assert.equal(await isTemplateSource(root), true);
});

test("a fork, a fresh copy and a non-git directory are not the template", async () => {
  assert.equal(
    await isTemplateSource(await gitFixture("git@github.com:someone/their-app.git")),
    false,
  );
  assert.equal(await isTemplateSource(await gitFixture(undefined)), false);
  const plain = await makeFixture({ "a.txt": "x" });
  roots.push(plain);
  assert.equal(await isTemplateSource(plain), false);
});

test("customize refuses to run on the template and changes nothing", async () => {
  const root = await gitFixture(`https://github.com/${TEMPLATE.repo}`);
  const { io, err } = captureIo();
  const code = await main(["--dir", root, "--name", "acme-chat"], io);
  assert.equal(code, 1);
  assert.match(err(), /template repository itself/);
});

test("customize runs on a fork (dry run prints nothing to do)", async () => {
  const root = await gitFixture("git@github.com:someone/their-app.git");
  const { io, out } = captureIo();
  const code = await main(["--dir", root, "--dry-run", "--name", "acme-chat"], io);
  assert.equal(code, 0);
  assert.match(out(), /Nothing to do\./);
});
