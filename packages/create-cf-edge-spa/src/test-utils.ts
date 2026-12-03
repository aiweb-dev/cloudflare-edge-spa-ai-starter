import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export interface TarSpec {
  path: string;
  // "file" (default), "dir", or a raw type flag such as "2" (symlink).
  type?: string;
  data?: string;
  mode?: number;
}

function header(path: string, type: string, size: number, mode: number): Buffer {
  const block = Buffer.alloc(512);
  block.write(path.slice(0, 100), 0, "utf8");
  block.write(`${mode.toString(8).padStart(7, "0")}\0`, 100, "ascii");
  block.write("0000000\0", 108, "ascii");
  block.write("0000000\0", 116, "ascii");
  block.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "ascii");
  block.write("00000000000\0", 136, "ascii");
  block.write("        ", 148, "ascii");
  block.write(type, 156, "ascii");
  block.write("ustar\0", 257, "ascii");
  block.write("00", 263, "ascii");
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
  return block;
}

function padded(data: Buffer): Buffer {
  const rest = data.length % 512;
  return rest === 0 ? data : Buffer.concat([data, Buffer.alloc(512 - rest)]);
}

/** Builds a gzipped tar the way GitHub serves one: a pax global header, then the entries. */
export function makeArchive(specs: TarSpec[], options: { paxPaths?: boolean } = {}): Buffer {
  const parts: Buffer[] = [];
  const global = Buffer.from("52 comment=0000000000000000000000000000000000000000\n");
  parts.push(header("pax_global_header", "g", global.length, 0o666), padded(global));
  for (const spec of specs) {
    const type = spec.type === "dir" ? "5" : (spec.type ?? "0");
    const data = Buffer.from(spec.data ?? "");
    if (options.paxPaths) {
      const record = ` path=${spec.path}\n`;
      let length = record.length + 1;
      while (`${length}${record}`.length !== length) length = `${length}${record}`.length;
      const pax = Buffer.from(`${length}${record}`);
      parts.push(header("PaxHeader", "x", pax.length, 0o644), padded(pax));
    }
    const name = options.paxPaths ? "truncated" : spec.path;
    parts.push(header(name, type, type === "0" ? data.length : 0, spec.mode ?? 0o644));
    if (type === "0") parts.push(padded(data));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

export async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "create-test-"));
}

export const removeDir = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true });
