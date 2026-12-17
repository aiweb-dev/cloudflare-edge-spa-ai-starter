import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Plan } from "./plan.ts";
import {
  findLeftovers,
  MAX_DERIVED_NAME_LENGTH,
  MAX_NAME_LENGTH,
  planRename,
  titleFromName,
  validateName,
} from "./rename.ts";
import { TEMPLATE } from "./template.ts";
import { makeFixture, removeFixture, snapshot } from "./test-utils.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await makeFixture(files);
  roots.push(root);
  return root;
}

test("names are validated against every place they are used", () => {
  assert.equal(validateName("acme-chat"), undefined);
  assert.equal(validateName("a1"), undefined);
  assert.match(validateName("Acme") ?? "", /lowercase/);
  assert.match(validateName("acme_chat") ?? "", /lowercase letters, digits and hyphens/);
  assert.match(validateName("1acme") ?? "", /start with a lowercase letter/);
  assert.match(validateName("acme-") ?? "", /end with a hyphen/);
  assert.match(validateName("acme--chat") ?? "", /two hyphens/);
  assert.match(validateName("a") ?? "", /at least/);
  assert.match(validateName("x".repeat(MAX_NAME_LENGTH + 1)) ?? "", /at most/);
  assert.equal(validateName("x".repeat(MAX_NAME_LENGTH)), undefined);
});

test("the maximum name length keeps the longest derived name in cloudflare.config.ts within the limit", async () => {
  const config = await readFile(join(REPO_ROOT, "apps/api/cloudflare.config.ts"), "utf8");
  let longestExtra = 0;
  for (const [, value] of config.matchAll(/"([^"\n]*cf-ai-spa[^"\n]*)"/g)) {
    // Hostnames (preview patterns) are not resource names: Cloudflare truncates preview aliases.
    if (!value || value.includes(".")) continue;
    longestExtra = Math.max(longestExtra, value.length - TEMPLATE.name.length);
  }
  assert.ok(longestExtra > 0, "expected derived names in cloudflare.config.ts");
  assert.ok(
    MAX_NAME_LENGTH + longestExtra <= MAX_DERIVED_NAME_LENGTH,
    `a ${MAX_NAME_LENGTH}-character name plus ${longestExtra} characters of suffix exceeds ${MAX_DERIVED_NAME_LENGTH}`,
  );
  // And the limit is tight: one more character would not fit, so the constant is not needlessly low.
  assert.ok(MAX_NAME_LENGTH + 1 + longestExtra > MAX_DERIVED_NAME_LENGTH);
});

test("display titles come from the name", () => {
  assert.equal(titleFromName("acme-chat"), "Acme Chat");
  assert.equal(titleFromName("x1"), "X1");
});

test("the template name and its display form are replaced everywhere, and nothing else changes", async () => {
  const root = await fixture({
    "wrangler.jsonc": '{ "name": "cf-ai-spa", "x": "cf-ai-spa-staging-agent-task" }',
    "apps/web/package.json": '{ "name": "@cf-ai-spa/web" }',
    "README.md": "# CF AI SPA\n\nSee cf-ai-spa.\n",
    "untouched.txt": "nothing here",
    "scripts/customize/template.ts": 'export const name = "cf-ai-spa";',
    "pnpm-lock.yaml": "'@cf-ai-spa/web': 1",
  });
  const before = await snapshot(root);
  const plan = new Plan(root);
  const result = await planRename(plan, "acme-chat");

  assert.deepEqual(result, { files: 3, replacements: 5 });
  assert.equal(
    await plan.read("wrangler.jsonc"),
    '{ "name": "acme-chat", "x": "acme-chat-staging-agent-task" }',
  );
  assert.equal(await plan.read("apps/web/package.json"), '{ "name": "@acme-chat/web" }');
  assert.equal(await plan.read("README.md"), "# Acme Chat\n\nSee acme-chat.\n");
  // The tooling and the lockfile keep the template name on purpose.
  assert.match((await plan.read("scripts/customize/template.ts")) ?? "", /cf-ai-spa/);
  assert.match((await plan.read("pnpm-lock.yaml")) ?? "", /cf-ai-spa/);
  assert.equal(await snapshot(root), before, "planning must not touch the disk");
});

test("an invalid name is rejected before anything is planned", async () => {
  const root = await fixture({ "a.txt": "cf-ai-spa" });
  const plan = new Plan(root);
  await assert.rejects(planRename(plan, "Bad Name"), /Invalid project name/);
  assert.equal(await plan.isEmpty(), true);
});

test("the leftover scan lists file and line for any remaining template name", async () => {
  const root = await fixture({
    "ok.txt": "acme-chat only",
    "bad.txt": "line one\nstray cf-ai-spa here\nline three",
    "also bad.md": "CF AI SPA",
  });
  const plan = new Plan(root);
  const leftovers = await findLeftovers(plan, "acme-chat");
  assert.deepEqual(
    leftovers.map((l) => `${l.file}:${l.line}`),
    ["also bad.md:1", "bad.txt:2"],
  );
});

test("a new name that contains the template name does not cause false positives", async () => {
  const root = await fixture({ "a.txt": "my-cf-ai-spa-app is the name" });
  const plan = new Plan(root);
  assert.deepEqual(await findLeftovers(plan, "my-cf-ai-spa-app"), []);
});

test("renaming twice with the same name changes nothing the second time", async () => {
  const root = await fixture({ "a.txt": "cf-ai-spa and CF AI SPA" });
  const first = new Plan(root);
  await planRename(first, "acme-chat");
  await first.apply();

  const second = new Plan(root);
  const result = await planRename(second, "acme-chat");
  assert.deepEqual(result, { files: 0, replacements: 0 });
  assert.equal(await second.isEmpty(), true);
});

test("every brand string found by the audit renders from the new name", async () => {
  // Read-only: plans against the real repository and never applies.
  const plan = new Plan(REPO_ROOT);
  await planRename(plan, "acme-chat");

  assert.match((await plan.read("apps/web/index.html")) ?? "", /<title>Acme Chat<\/title>/);
  assert.match((await plan.read("README.md")) ?? "", /^# Acme Chat$/m);
  assert.match((await plan.read("apps/web/src/routes/__root.tsx")) ?? "", /\bAcme Chat\b/);
  assert.match((await plan.read("apps/api/src/lib/email.ts")) ?? "", /name: "Acme Chat"/);
});
