import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractEntries, readTarGz } from "./tar.ts";

// owner/repo of the template on GitHub. A test keeps this in step with the customize scripts.
export const TEMPLATE_REPO = "aiweb-dev/cloudflare-edge-spa-ai-starter";

/** A released version of this package always fetches the tag with its own version. */
export function defaultRef(version: string): string {
  return `v${version}`;
}

export function archiveUrl(ref: string): string {
  return `https://codeload.github.com/${TEMPLATE_REPO}/tar.gz/${encodeURIComponent(ref).replaceAll("%2F", "/")}`;
}

export async function downloadArchive(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  let response: Response;
  try {
    response = await fetchImpl(url, { redirect: "follow" });
  } catch (err) {
    throw new Error(`Could not download the template from ${url}: ${(err as Error).message}`);
  }
  if (!response.ok) {
    throw new Error(
      `Could not download the template from ${url}: HTTP ${response.status}. Check the ref, or use --template-dir with a local copy.`,
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

// Never part of a template copy taken from a working tree.
const SKIPPED = new Set([
  "node_modules",
  ".git",
  "dist",
  ".wrangler",
  ".cloudflare",
  "coverage",
  ".playwright-mcp",
  ".dev.vars",
]);

const isSkipped = (name: string): boolean => SKIPPED.has(name) || name.endsWith(".tsbuildinfo");

export async function copyLocalTemplate(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (isSkipped(entry.name)) continue;
    await cp(join(from, entry.name), join(to, entry.name), {
      recursive: true,
      filter: (source) => !isSkipped(source.split("/").pop() ?? ""),
    });
  }
}

export interface TemplateSource {
  ref?: string | undefined;
  templateDir?: string | undefined;
  version: string;
  fetch: typeof fetch;
}

/** Puts the template into a fresh temporary directory and returns it. The caller removes it. */
export async function stageTemplate(source: TemplateSource): Promise<string> {
  const staging = await mkdtemp(join(tmpdir(), "create-cf-edge-spa-"));
  try {
    if (source.templateDir) {
      await copyLocalTemplate(source.templateDir, staging);
    } else {
      const url = archiveUrl(source.ref ?? defaultRef(source.version));
      const archive = await downloadArchive(url, source.fetch);
      await extractEntries(readTarGz(archive), staging);
    }
    return staging;
  } catch (err) {
    await rm(staging, { recursive: true, force: true });
    throw err;
  }
}
