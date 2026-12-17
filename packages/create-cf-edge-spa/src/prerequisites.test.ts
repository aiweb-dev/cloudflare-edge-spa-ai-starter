import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNode, checkPnpm } from "./prerequisites.ts";

test("Node 26 and later pass; earlier versions fail with an install hint", () => {
  assert.match(checkNode("24.0.0")?.message ?? "", /Node\.js 26 or later is required/);
  assert.equal(checkNode("26.13.1"), undefined);
  assert.match(
    checkNode("22.12.0")?.message ?? "",
    /Node\.js 26 or later is required \(this is 22\.12\.0\)/,
  );
  assert.match(checkNode("20.13.1")?.hint ?? "", /nodejs\.org/);
});

test("a missing pnpm is explained, and this command does not install tools", () => {
  assert.equal(checkPnpm("12.6.0"), undefined);
  const problem = checkPnpm(undefined);
  assert.match(problem?.message ?? "", /pnpm is required/);
  assert.match(problem?.hint ?? "", /corepack enable/);
  assert.match(problem?.hint ?? "", /does not install tools/);
});

// npm links the `bin` file as it is and runs it directly, so without a shebang the shell
// interprets the JavaScript (found by running the packed package with `npm exec`).
test("the bin file starts with a node shebang, and the build keeps it", async () => {
  const { readFile } = await import("node:fs/promises");
  const { dirname, join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const source = await readFile(join(dirname(fileURLToPath(import.meta.url)), "cli.ts"), "utf8");
  assert.equal(source.split("\n")[0], "#!/usr/bin/env node");
});
