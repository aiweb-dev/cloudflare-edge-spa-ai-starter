import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CommandResult, CommandRunner } from "./command.ts";

export async function makeProject(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "local-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, rel);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

export const removeProject = (root: string): Promise<void> =>
  rm(root, { recursive: true, force: true });

/** A runner that answers from a table keyed by the command line, and records every call. */
export function fakeRunner(answers: Record<string, Partial<CommandResult>>): {
  run: CommandRunner;
  calls: string[];
} {
  const calls: string[] = [];
  const run: CommandRunner = async (command, args) => {
    const line = [command, ...args].join(" ");
    calls.push(line);
    const key = Object.keys(answers).find((k) => line.startsWith(k));
    return { code: 0, stdout: "", stderr: "", ...(key ? answers[key] : { code: 127 }) };
  };
  return { run, calls };
}

export const EXAMPLE = [
  "# Local development secrets",
  "ENVIRONMENT=development",
  "AI_GATEWAY_ID=default",
  "BETTER_AUTH_SECRET=replace-with-a-random-32-byte-secret",
  "BETTER_AUTH_URL=http://localhost:5173",
  "# GITHUB_CLIENT_ID=",
  "",
].join("\n");
