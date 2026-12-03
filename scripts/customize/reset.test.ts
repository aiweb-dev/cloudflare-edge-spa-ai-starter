import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { main } from "./index.ts";
import { Plan } from "./plan.ts";
import { planReset } from "./reset.ts";
import { captureIo, makeFixture, removeFixture } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

const templateFiles = {
  "wrangler.jsonc": '{ "name": "cf-ai-spa" }',
  "package.json":
    '{\n  "scripts": {\n    "dev": "d",\n    "customize": "node scripts/customize/index.ts",\n    "local:setup": "s"\n  }\n}',
  "openspec/config.yaml": "schema: spec-driven\n",
  "openspec/changes/some-change/proposal.md": "x",
  "openspec/changes/archive/old/proposal.md": "x",
  ".claude/commands/opsx/apply.md": "x",
  ".claude/skills/openspec-explore/SKILL.md": "x",
  ".claude/skills/add-binding/SKILL.md": "x",
  ".claude/settings.local.json": "{}",
  ".playwright-mcp/page.yml": "x",
  "packages/create-thing/package.json": "{}",
  "packages/shared/package.json": "{}",
  "docs/customizing.md": "x",
  "docs/go-live.md": "x",
  "scripts/customize/index.ts": "x",
  "scripts/ci/scaffold.ts": "x",
  ".github/workflows/scaffold.yml": "x",
  ".github/workflows/release.yml": "x",
  "CONTRIBUTING.md": "x",
  ".github/workflows/ci.yml": "x",
  "scripts/local/setup.ts": "x",
  "scripts/tsconfig.json": "{}",
};

async function fixture(files: Record<string, string> = templateFiles): Promise<string> {
  const root = await makeFixture(files);
  roots.push(root);
  return root;
}

async function gone(root: string, rel: string): Promise<boolean> {
  try {
    await access(join(root, rel));
    return false;
  } catch {
    return true;
  }
}

test("template planning state, local settings, the create package and the customize tooling are removed", async () => {
  const plan = new Plan(await fixture());
  await planReset(plan, { git: false, openspec: true });
  for (const rel of [
    "openspec/changes/some-change/proposal.md",
    "openspec/changes/archive/old/proposal.md",
    ".claude/settings.local.json",
    ".playwright-mcp/page.yml",
    "packages/create-thing/package.json",
    "docs/customizing.md",
    "scripts/customize/index.ts",
    "scripts/ci/scaffold.ts",
    ".github/workflows/scaffold.yml",
    ".github/workflows/release.yml",
    "CONTRIBUTING.md",
  ]) {
    assert.equal(await plan.exists(rel), false, `${rel} should be removed`);
  }
  for (const rel of [
    "wrangler.jsonc",
    "packages/shared/package.json",
    "docs/go-live.md",
    ".github/workflows/ci.yml",
    "scripts/local/setup.ts",
    "scripts/tsconfig.json",
    "openspec/config.yaml",
    ".claude/commands/opsx/apply.md",
    ".claude/skills/openspec-explore/SKILL.md",
    ".claude/skills/add-binding/SKILL.md",
    "openspec/changes/.gitkeep",
  ]) {
    assert.equal(await plan.exists(rel), true, `${rel} should remain`);
  }
});

test("the customize script is removed from package.json and the other scripts are untouched", async () => {
  const plan = new Plan(await fixture());
  await planReset(plan, { git: false, openspec: true });
  const pkg = JSON.parse((await plan.read("package.json")) ?? "") as {
    scripts: Record<string, string>;
  };
  assert.deepEqual(Object.keys(pkg.scripts), ["dev", "local:setup"]);
});

test("--no-openspec also removes the OpenSpec workflow files, and nothing else", async () => {
  const plan = new Plan(await fixture());
  await planReset(plan, { git: false, openspec: false });
  for (const rel of [
    "openspec/config.yaml",
    ".claude/commands/opsx/apply.md",
    ".claude/skills/openspec-explore/SKILL.md",
  ]) {
    assert.equal(await plan.exists(rel), false, `${rel} should be removed`);
  }
  assert.equal(await plan.exists(".claude/skills/add-binding/SKILL.md"), true);
});

test("a repository is initialized only when there is none", async () => {
  const fresh = new Plan(await fixture());
  await planReset(fresh, { git: true, openspec: true });
  assert.deepEqual(
    (await fresh.changes()).runs.map((r) => r.description),
    ["git init"],
  );

  const skipped = new Plan(await fixture());
  await planReset(skipped, { git: false, openspec: true });
  assert.deepEqual((await skipped.changes()).runs, []);

  const existing = new Plan(
    await fixture({ ...templateFiles, ".git/HEAD": "ref: refs/heads/main" }),
  );
  await planReset(existing, { git: true, openspec: true });
  assert.deepEqual((await existing.changes()).runs, [], "an existing repository is never replaced");
  assert.equal(await existing.exists(".git"), true);
});

test("the full run leaves a project with no template state, a repository, and no customize command", async () => {
  const root = await fixture();
  const { io, err } = captureIo();
  const code = await main(["--dir", root, "--name", "acme-chat", "--no-prompt"], io);
  assert.equal(code, 0, err());

  assert.equal(await gone(root, "openspec/changes/some-change"), true);
  assert.equal(await gone(root, "scripts/customize"), true);
  assert.equal(await gone(root, "docs/customizing.md"), true);
  await access(join(root, ".git"));
  assert.equal(await readFile(join(root, "wrangler.jsonc"), "utf8"), '{ "name": "acme-chat" }');
  assert.doesNotMatch(await readFile(join(root, "package.json"), "utf8"), /"customize"/);
});

test("--no-git skips repository creation in a full run", async () => {
  const root = await fixture();
  const { io } = captureIo();
  await main(["--dir", root, "--name", "acme-chat", "--no-prompt", "--no-git"], io);
  assert.equal(await gone(root, ".git"), true);
});
