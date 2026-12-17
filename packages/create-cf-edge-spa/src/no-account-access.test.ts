import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");

// Anything that would talk to, or authenticate with, a Cloudflare account.
const FORBIDDEN: [RegExp, string][] = [
  [/api\.cloudflare\.com|dash\.cloudflare\.com/, "a Cloudflare API host"],
  [/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|CF_API_TOKEN/, "a Cloudflare credential variable"],
  [
    /wrangler(?:\s+|["',\s]+)(?:login|logout|whoami|deploy|publish|secret|d1\s+create|kv\s+namespace\s+create|r2\s+bucket\s+create)\b/,
    "a wrangler command that needs an account",
  ],
  [/\.wrangler\/config|Library\/Preferences\/\.wrangler/, "wrangler's credential store"],
  [
    /\bcf(?:\s+|["',\s]+)(?:auth|deploy|previews|workers\s+secrets|d1\s+create|kv\s+namespaces\s+create|r2\s+buckets\s+create)\b/,
    "a cf command that needs an account",
  ],
];

async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(path)));
    else if (
      /\.ts$/.test(entry.name) &&
      !/\.test\.ts$/.test(entry.name) &&
      entry.name !== "test-utils.ts"
    )
      found.push(path);
  }
  return found;
}

for (const [label, dir] of [
  ["the create command", here],
  ["the customize scripts", join(repo, "scripts/customize")],
] as const) {
  test(`${label} never talks to, or authenticates with, a Cloudflare account`, async () => {
    for (const file of await sources(dir)) {
      const text = await readFile(file, "utf8");
      for (const [pattern, what] of FORBIDDEN) {
        assert.doesNotMatch(text, pattern, `${file} mentions ${what}`);
      }
    }
  });
}
