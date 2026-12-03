import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { gunzipSync } from "node:zlib";

const BLOCK = 512;

export interface TarEntry {
  /** Path inside the archive with the leading `repo-ref/` directory removed. */
  path: string;
  type: "file" | "directory";
  mode: number;
  data: Buffer;
}

function cString(buf: Buffer, start: number, length: number): string {
  const slice = buf.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8");
}

function octal(buf: Buffer, start: number, length: number): number {
  const text = cString(buf, start, length).trim();
  return text === "" ? 0 : Number.parseInt(text, 8);
}

/** Parses the `length key=value\n` records of a pax extended header. */
function paxRecords(data: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space === -1) break;
    const length = Number.parseInt(data.subarray(offset, space).toString("utf8"), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const record = data.subarray(space + 1, offset + length - 1).toString("utf8");
    const eq = record.indexOf("=");
    if (eq > 0) records[record.slice(0, eq)] = record.slice(eq + 1);
    offset += length;
  }
  return records;
}

/**
 * Reads a gzipped tar archive such as the ones GitHub serves for a ref. It understands regular
 * files and directories, pax extended and global headers, and GNU long names. Links and device
 * files are refused: a template has no use for them and they are a classic way to escape the
 * target directory.
 */
export function readTarGz(archive: Buffer): TarEntry[] {
  const tar = gunzipSync(archive);
  const entries: TarEntry[] = [];
  let longPath: string | undefined;
  let paxPath: string | undefined;
  let offset = 0;

  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    const size = octal(header, 124, 12);
    const flag = String.fromCharCode(header[156] ?? 0);
    const dataStart = offset + BLOCK;
    const data = tar.subarray(dataStart, dataStart + size);
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;

    if (flag === "x") {
      paxPath = paxRecords(data).path ?? paxPath;
      continue;
    }
    if (flag === "g") continue;
    if (flag === "L") {
      longPath = cString(data, 0, data.length);
      continue;
    }

    const prefix = cString(header, 345, 155);
    const name = cString(header, 0, 100);
    const fullPath = paxPath ?? longPath ?? (prefix ? `${prefix}/${name}` : name);
    paxPath = undefined;
    longPath = undefined;

    if (flag === "0" || flag === "\0" || flag === "") {
      entries.push({
        path: stripRoot(fullPath),
        type: "file",
        mode: octal(header, 100, 8),
        data: Buffer.from(data),
      });
    } else if (flag === "5") {
      entries.push({
        path: stripRoot(fullPath),
        type: "directory",
        mode: octal(header, 100, 8),
        data: Buffer.alloc(0),
      });
    } else {
      throw new Error(
        `Refusing archive entry "${fullPath}": unsupported type "${flag}" (links and devices are not allowed)`,
      );
    }
  }
  return entries.filter((entry) => entry.path !== "");
}

/** GitHub archives hold everything under one `<repo>-<ref>/` directory. */
function stripRoot(path: string): string {
  const parts = path.replace(/\/+$/, "").split("/");
  return parts.slice(1).join("/");
}

/** Writes entries under `target`, refusing any path that would land outside it. */
export async function extractEntries(entries: readonly TarEntry[], target: string): Promise<void> {
  const root = resolve(target);
  for (const entry of entries) {
    const destination = resolve(root, entry.path);
    if (destination !== root && !destination.startsWith(root + sep)) {
      throw new Error(`Refusing archive entry outside the target directory: ${entry.path}`);
    }
    if (entry.type === "directory") {
      await mkdir(destination, { recursive: true });
      continue;
    }
    await mkdir(dirname(destination), { recursive: true });
    // Keep the executable bit (scripts), drop everything else.
    await writeFile(destination, entry.data, { mode: entry.mode & 0o111 ? 0o755 : 0o644 });
  }
}
