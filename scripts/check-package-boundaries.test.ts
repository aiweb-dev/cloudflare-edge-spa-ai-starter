import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkBoundaries } from "./check-package-boundaries.ts";

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "boundaries-"));
  const all = {
    "apps/api/package.json": JSON.stringify({ name: "@x/api" }),
    "apps/web/package.json": JSON.stringify({ name: "@x/web" }),
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

test("a package that imports only itself and npm packages passes", async () => {
  const root = await fixture({
    "packages/kit/package.json": JSON.stringify({ name: "@x/kit", dependencies: { hono: "1" } }),
    "packages/kit/src/index.ts": 'import { Hono } from "hono";\nimport "./other.js";\n',
    "packages/kit/src/other.ts": "export {};\n",
  });
  try {
    assert.deepEqual(await checkBoundaries(root), []);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("a relative import into apps/ fails and names the file", async () => {
  const root = await fixture({
    "packages/kit/package.json": JSON.stringify({ name: "@x/kit" }),
    "packages/kit/src/index.ts": 'import "../../../apps/api/src/env.js";\n',
  });
  try {
    const problems = await checkBoundaries(root);
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.file, join("packages", "kit", "src", "index.ts"));
    assert.match(problems[0]?.message ?? "", /apps\/api\/src\/env\.js/);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("an app package name, as an import or a dependency, fails", async () => {
  const root = await fixture({
    "packages/kit/package.json": JSON.stringify({
      name: "@x/kit",
      devDependencies: { "@x/api": "workspace:*" },
    }),
    "packages/kit/src/index.ts": 'export type { AppType } from "@x/api/app";\n',
  });
  try {
    const problems = await checkBoundaries(root);
    assert.deepEqual(problems.map((p) => p.file).sort(), [
      join("packages", "kit", "package.json"),
      join("packages", "kit", "src", "index.ts"),
    ]);
  } finally {
    await rm(root, { recursive: true });
  }
});
