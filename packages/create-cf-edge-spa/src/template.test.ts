import assert from "node:assert/strict";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  archiveUrl,
  copyLocalTemplate,
  defaultRef,
  downloadArchive,
  stageTemplate,
  TEMPLATE_REPO,
} from "./template.ts";
import { makeArchive, removeDir, tempDir } from "./test-utils.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(removeDir));
});

const respond = (body: Buffer, status = 200): typeof fetch =>
  (async () => new Response(new Uint8Array(body), { status })) as typeof fetch;

test("a released version fetches the tag with its own version", () => {
  assert.equal(defaultRef("1.4.2"), "v1.4.2");
  assert.equal(archiveUrl("v1.4.2"), `https://codeload.github.com/${TEMPLATE_REPO}/tar.gz/v1.4.2`);
  assert.equal(
    archiveUrl("feature/x"),
    `https://codeload.github.com/${TEMPLATE_REPO}/tar.gz/feature/x`,
  );
});

test("the repository named here is the one the customize scripts refuse to run in", async () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const scripts = await readFile(join(here, "../../../scripts/customize/template.ts"), "utf8");
  assert.match(scripts, new RegExp(`repo: "${TEMPLATE_REPO}"`));
});

test("a failed download names the URL and the cause", async () => {
  const url = archiveUrl("v0.0.1");
  await assert.rejects(
    downloadArchive(url, respond(Buffer.alloc(0), 404)),
    new RegExp(`${url.replaceAll(".", "\\.")}: HTTP 404`),
  );
  const offline = (async () => {
    throw new Error("getaddrinfo ENOTFOUND codeload.github.com");
  }) as typeof fetch;
  await assert.rejects(downloadArchive(url, offline), /ENOTFOUND/);
});

test("staging unpacks a downloaded release into a temporary directory", async () => {
  const archive = makeArchive([
    { path: "repo-v1/package.json", data: "{}" },
    { path: "repo-v1/scripts/customize/index.ts", data: "// x" },
  ]);
  const staging = await stageTemplate({ version: "1.0.0", fetch: respond(archive) });
  dirs.push(staging);
  assert.equal(await readFile(join(staging, "package.json"), "utf8"), "{}");
  await access(join(staging, "scripts/customize/index.ts"));
});

test("staging leaves nothing behind when the download fails", async () => {
  const staged = async () =>
    (await readdir(tmpdir())).filter((n) => n.startsWith("create-cf-edge-spa-")).sort();
  const before = await staged();
  await assert.rejects(
    stageTemplate({ version: "1.0.0", fetch: respond(Buffer.alloc(0), 500) }),
    /HTTP 500/,
  );
  await assert.rejects(
    stageTemplate({ version: "1.0.0", fetch: respond(Buffer.from("not a tar")) }),
  );
  assert.deepEqual(await staged(), before);
});

test("a local template copy skips dependencies, build output and secrets", async () => {
  const from = await tempDir();
  const to = await tempDir();
  dirs.push(from, to);
  for (const rel of [
    "package.json",
    "apps/api/src/a.ts",
    "node_modules/x/index.js",
    ".git/HEAD",
    "apps/web/dist/a.js",
    ".dev.vars",
    ".wrangler/state/x",
    "apps/api/.cloudflare/state/x",
  ]) {
    await mkdir(dirname(join(from, rel)), { recursive: true });
    await writeFile(join(from, rel), "x");
  }
  await copyLocalTemplate(from, to);
  await access(join(to, "package.json"));
  await access(join(to, "apps/api/src/a.ts"));
  for (const rel of [
    "node_modules",
    ".git",
    "apps/web/dist",
    ".dev.vars",
    ".wrangler",
    "apps/api/.cloudflare",
  ]) {
    await assert.rejects(access(join(to, rel)), `${rel} must not be copied`);
  }
});
