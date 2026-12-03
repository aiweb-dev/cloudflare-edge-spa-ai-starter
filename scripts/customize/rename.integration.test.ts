import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { main } from "./index.ts";
import { captureIo, copyTree, removeFixture } from "./test-utils.ts";

const run = promisify(execFile);
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const copies: string[] = [];
after(async () => {
  await Promise.all(copies.map(removeFixture));
});

// Renames a copy of the real repository, then proves the workspace still resolves and installs.
// Offline: dependencies come from the pnpm store, so this needs a previous install on this machine.
test("a renamed copy of the repository installs, with the lockfile regenerated", async () => {
  const copy = join(tmpdir(), `customize-int-${process.pid}-${Date.now()}`);
  copies.push(copy);
  await copyTree(REPO_ROOT, copy);
  const { io, err, out } = captureIo();
  const code = await main(["--dir", copy, "--name", "acme-chat", "--no-prompt"], io);
  assert.equal(code, 0, err() || out());

  // The reset step removed this repository's planning state and the tooling itself.
  await assert.rejects(access(join(copy, "openspec/changes/create-starter-cli")));
  await assert.rejects(access(join(copy, "scripts/customize")));
  await access(join(copy, "scripts/tsconfig.json"));

  const pkg = JSON.parse(await readFile(join(copy, "apps/web/package.json"), "utf8")) as {
    name: string;
    dependencies: Record<string, string>;
  };
  assert.equal(pkg.name, "@acme-chat/web");
  assert.ok("@acme-chat/shared" in pkg.dependencies);

  await run("pnpm", ["install", "--prefer-offline", "--no-frozen-lockfile", "--ignore-scripts"], {
    cwd: copy,
    timeout: 120_000,
  });
  const lock = await readFile(join(copy, "pnpm-lock.yaml"), "utf8");
  assert.match(lock, /@acme-chat\/shared/);
  assert.doesNotMatch(lock, /@cf-ai-spa\//);
});
