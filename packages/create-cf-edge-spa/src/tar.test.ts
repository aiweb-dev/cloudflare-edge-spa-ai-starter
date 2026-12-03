import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { extractEntries, readTarGz } from "./tar.ts";
import { makeArchive, removeDir, tempDir } from "./test-utils.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(removeDir));
});

test("the leading repository directory is removed and files keep their content", () => {
  const archive = makeArchive([
    { path: "repo-v1/", type: "dir" },
    { path: "repo-v1/README.md", data: "hello" },
    { path: "repo-v1/apps/api/index.ts", data: "export {};\n" },
  ]);
  const entries = readTarGz(archive);
  assert.deepEqual(
    entries.map((e) => `${e.type}:${e.path}`),
    ["file:README.md", "file:apps/api/index.ts"],
    "the root directory entry itself is dropped",
  );
  assert.equal(entries[0]?.data.toString(), "hello");
});

test("long paths from pax headers are honoured", () => {
  const long = `repo-v1/${"deeply/".repeat(30)}file.txt`;
  const entries = readTarGz(makeArchive([{ path: long, data: "x" }], { paxPaths: true }));
  assert.equal(entries[0]?.path, `${"deeply/".repeat(30)}file.txt`);
});

test("links and device files are refused", () => {
  assert.throws(
    () => readTarGz(makeArchive([{ path: "repo-v1/evil", type: "2" }])),
    /unsupported type "2"/,
  );
});

test("an entry that would land outside the target is refused", async () => {
  const dir = await tempDir();
  dirs.push(dir);
  const entries = readTarGz(makeArchive([{ path: "repo-v1/../../escape.txt", data: "x" }]));
  await assert.rejects(extractEntries(entries, dir), /outside the target directory/);
});

test("extraction writes files, keeps the executable bit and drops other modes", async () => {
  const dir = await tempDir();
  dirs.push(dir);
  const entries = readTarGz(
    makeArchive([
      { path: "repo-v1/bin/run.sh", data: "#!/bin/sh\n", mode: 0o755 },
      { path: "repo-v1/plain.txt", data: "plain", mode: 0o666 },
    ]),
  );
  await extractEntries(entries, dir);
  assert.equal(await readFile(join(dir, "plain.txt"), "utf8"), "plain");
  assert.ok(((await stat(join(dir, "bin/run.sh"))).mode & 0o111) !== 0);
  assert.equal((await stat(join(dir, "plain.txt"))).mode & 0o777, 0o644);
});
