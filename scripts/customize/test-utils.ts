import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Creates a temp directory populated from `files` (relative path -> content). */
export async function makeFixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "customize-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, rel);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

export async function copyTree(from: string, to: string): Promise<void> {
  await cp(from, to, {
    recursive: true,
    filter: (src) =>
      !/(^|\/)(node_modules|\.git|dist|\.wrangler|\.cloudflare)(\/|$)/.test(src.slice(from.length)),
  });
}

export async function removeFixture(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true });
}

/** A hash of every file path and its bytes, to prove a directory did not change. */
export async function snapshot(root: string): Promise<string> {
  const hash = createHash("sha256");
  const walk = async (rel: string): Promise<void> => {
    const entries = await readdir(join(root, rel), { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        hash.update(`dir:${child}\n`);
        await walk(child);
      } else {
        hash.update(`file:${child}\n`);
        hash.update(await readFile(join(root, child)));
      }
    }
  };
  await walk("");
  return hash.digest("hex");
}

import { PassThrough } from "node:stream";
import type { Io } from "./io.ts";

/** An Io whose output is collected, and whose input can be fed with `stdin.write(...)`. */
export function captureIo(): { io: Io; stdin: PassThrough; out: () => string; err: () => string } {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const out: string[] = [];
  const err: string[] = [];
  stdout.on("data", (chunk: Buffer) => out.push(chunk.toString()));
  stderr.on("data", (chunk: Buffer) => err.push(chunk.toString()));
  return { io: { stdin, stdout, stderr }, stdin, out: () => out.join(""), err: () => err.join("") };
}
