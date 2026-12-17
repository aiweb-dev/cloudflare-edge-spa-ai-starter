import { spawn } from "node:child_process";
import type { Dirent } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// Directories that are never part of the project's own files.
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".wrangler",
  ".cloudflare",
  "coverage",
]);

export interface RunOp {
  command: string;
  args: string[];
  // Relative to the plan root; "." by default.
  cwd: string;
  description: string;
}

export interface PlanChanges {
  deletes: string[];
  writes: string[];
  runs: RunOp[];
}

export type Runner = (op: RunOp, root: string) => Promise<void>;

function isMissing(err: unknown): boolean {
  const code = (err as { code?: string }).code;
  return code === "ENOENT" || code === "EISDIR" || code === "ENOTDIR";
}

function looksBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8000).includes(0);
}

/**
 * A set of file and process operations that is computed first and applied later.
 *
 * File operations live in an in-memory overlay on top of the project directory, so later steps
 * (feature removal after a rename, for example) see the result of earlier ones without anything
 * touching the disk. `--dry-run` prints `changes()`; a real run calls `apply()`. Because nothing
 * but `apply()` writes, the dry-run guarantee holds by construction.
 *
 * Paths are always relative to the root and use `/` separators.
 */
export class Plan {
  readonly root: string;
  readonly #writes = new Map<string, string>();
  readonly #deletes = new Set<string>();
  readonly #runs: RunOp[] = [];

  constructor(root: string) {
    this.root = root;
  }

  #isDeleted(rel: string): boolean {
    for (const gone of this.#deletes) {
      if (rel === gone || rel.startsWith(`${gone}/`)) return true;
    }
    return false;
  }

  /** The file's text, or undefined when it is missing, deleted in this plan, or binary. */
  async read(rel: string): Promise<string | undefined> {
    const pending = this.#writes.get(rel);
    if (pending !== undefined) return pending;
    if (this.#isDeleted(rel)) return undefined;
    try {
      const buf = await readFile(join(this.root, rel));
      return looksBinary(buf) ? undefined : buf.toString("utf8");
    } catch (err) {
      if (isMissing(err)) return undefined;
      throw err;
    }
  }

  async exists(rel: string): Promise<boolean> {
    if (this.#writes.has(rel)) return true;
    if (this.#isDeleted(rel)) return false;
    try {
      await readFile(join(this.root, rel));
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === "EISDIR") return true;
      if (isMissing(err)) return false;
      throw err;
    }
  }

  write(rel: string, content: string): void {
    this.#writes.set(rel, content);
  }

  /** Deletes a file or a whole directory. */
  delete(rel: string): void {
    for (const written of [...this.#writes.keys()]) {
      if (written === rel || written.startsWith(`${rel}/`)) this.#writes.delete(written);
    }
    this.#deletes.add(rel);
  }

  run(op: Omit<RunOp, "cwd"> & { cwd?: string }): void {
    this.#runs.push({ ...op, cwd: op.cwd ?? "." });
  }

  /** Every file in the project as the plan would leave it, skipping dependency and VCS dirs. */
  async list(): Promise<string[]> {
    const found = new Set<string>();
    const walk = async (rel: string): Promise<void> => {
      let entries: Dirent[];
      try {
        entries = await readdir(join(this.root, rel), { withFileTypes: true });
      } catch (err) {
        if (isMissing(err)) return;
        throw err;
      }
      for (const entry of entries) {
        const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (this.#isDeleted(child)) continue;
        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name)) await walk(child);
        } else if (entry.isFile()) {
          found.add(child);
        }
      }
    };
    await walk("");
    for (const rel of this.#writes.keys()) found.add(rel);
    return [...found].sort();
  }

  /** What `apply()` would change. A write that leaves a file identical is not a change. */
  async changes(): Promise<PlanChanges> {
    const writes: string[] = [];
    for (const [rel, content] of [...this.#writes].sort(([a], [b]) => a.localeCompare(b))) {
      let current: string | undefined;
      try {
        current = await readFile(join(this.root, rel), "utf8");
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
      if (current !== content) writes.push(rel);
    }
    const deletes: string[] = [];
    for (const rel of [...this.#deletes].sort()) {
      if (await this.#existsOnDisk(rel)) deletes.push(rel);
    }
    return { deletes, writes, runs: [...this.#runs] };
  }

  async #existsOnDisk(rel: string): Promise<boolean> {
    try {
      await readdir(join(this.root, rel));
      return true;
    } catch (err) {
      if (!isMissing(err)) throw err;
    }
    try {
      await readFile(join(this.root, rel));
      return true;
    } catch (err) {
      if (isMissing(err)) return false;
      throw err;
    }
  }

  async isEmpty(): Promise<boolean> {
    const { deletes, writes, runs } = await this.changes();
    return deletes.length === 0 && writes.length === 0 && runs.length === 0;
  }

  /** Human-readable lines for `--dry-run`. */
  async describe(): Promise<string[]> {
    const { deletes, writes, runs } = await this.changes();
    return [
      ...deletes.map((rel) => `delete  ${rel}`),
      ...writes.map((rel) => `write   ${rel}`),
      ...runs.map((op) => `run     ${op.description}`),
    ];
  }

  async apply(runner: Runner = defaultRunner): Promise<void> {
    const { deletes, writes, runs } = await this.changes();
    for (const rel of deletes) await rm(join(this.root, rel), { recursive: true, force: true });
    for (const rel of writes) {
      const target = join(this.root, rel);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, this.#writes.get(rel) ?? "");
    }
    for (const op of runs) await runner(op, this.root);
  }
}

export const defaultRunner: Runner = (op, root) =>
  new Promise((resolve, reject) => {
    const child = spawn(op.command, op.args, { cwd: join(root, op.cwd), stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${op.description} failed (exit code ${code})`));
    });
  });
