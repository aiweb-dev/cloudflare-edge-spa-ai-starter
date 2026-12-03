import type { Readable, Writable } from "node:stream";

/** The process's streams, injectable so tests can drive prompts and capture output. */
export interface Io {
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
}

export const processIo: Io = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
};

export function say(stream: Writable, text: string): void {
  stream.write(`${text}\n`);
}
