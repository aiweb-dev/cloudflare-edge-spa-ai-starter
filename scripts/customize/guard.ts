import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { TEMPLATE } from "./template.ts";

const run = promisify(execFile);

/** Reduces a git remote URL to a lowercase `owner/repo`, or undefined if it is not recognizable. */
export function normalizeRemote(url: string): string | undefined {
  const match = url.trim().match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!match?.[1] || !match[2]) return undefined;
  return `${match[1]}/${match[2]}`.toLowerCase();
}

/**
 * True when `dir` is a checkout of the template repository itself. Customizing renames files,
 * deletes this repo's own planning state and removes the scripts, so it must never run here.
 */
export async function isTemplateSource(dir: string): Promise<boolean> {
  try {
    const { stdout } = await run("git", ["-C", dir, "config", "--get", "remote.origin.url"]);
    return normalizeRemote(stdout) === TEMPLATE.repo;
  } catch {
    // Not a git repository, or no origin: a fresh copy, which is what customize is for.
    return false;
  }
}
