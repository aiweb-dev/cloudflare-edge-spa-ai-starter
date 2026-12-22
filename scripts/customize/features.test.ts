import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  cutRegions,
  featuresToRemove,
  isMarkerSkipped,
  type Manifest,
  markerIds,
  parseManifest,
  planFeatures,
  resolveRemoval,
  TEMPLATE_ONLY,
} from "./features.ts";
import { Plan } from "./plan.ts";
import { makeFixture, removeFixture } from "./test-utils.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeFixture));
});

const manifest: Manifest = {
  features: {
    sandbox: {
      title: "S",
      description: "",
      dependsOn: [],
      delete: ["src/sandbox.ts"],
      removeLines: [],
      replacements: [],
    },
    tasks: {
      title: "T",
      description: "",
      dependsOn: ["sandbox"],
      delete: ["src/tasks.ts"],
      removeLines: [],
      replacements: [],
    },
    email: {
      title: "E",
      description: "",
      dependsOn: [],
      delete: [],
      removeLines: [{ file: "package.json", pattern: '"dev:email"' }],
      replacements: [],
    },
  },
};
const known = new Set(Object.keys(manifest.features));

test("the real manifest parses and its dependencies are known features", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  assert.deepEqual(Object.keys(parsed.features), [
    "sandbox",
    "agent-tasks",
    "email",
    "social-login",
    "chat-demo",
    "evals",
  ]);
  assert.deepEqual(parsed.features["agent-tasks"]?.dependsOn, ["sandbox"]);
});

test("a dependency on an unknown feature is rejected", () => {
  const bad = JSON.stringify({
    features: {
      a: { title: "", description: "", dependsOn: ["nope"], delete: [], removeLines: [] },
    },
  });
  assert.throws(() => parseManifest(bad), /unknown feature "nope"/);
});

test("removing a feature cascades to its dependents and says why", () => {
  assert.deepEqual(resolveRemoval(manifest, ["sandbox"]), {
    removed: ["sandbox", "tasks"],
    cascaded: { tasks: "sandbox" },
  });
  assert.deepEqual(resolveRemoval(manifest, ["email"]), { removed: ["email"], cascaded: {} });
  assert.deepEqual(resolveRemoval(manifest, ["tasks"]), { removed: ["tasks"], cascaded: {} });
  assert.throws(() => resolveRemoval(manifest, ["ghost"]), /Unknown feature "ghost"/);
});

test("features to keep become features to remove", () => {
  assert.deepEqual(featuresToRemove(manifest, undefined), []);
  assert.deepEqual(featuresToRemove(manifest, "all"), []);
  assert.deepEqual(featuresToRemove(manifest, "none"), ["sandbox", "tasks", "email"]);
  assert.deepEqual(featuresToRemove(manifest, "email, tasks"), ["sandbox"]);
  assert.throws(() => featuresToRemove(manifest, "email,ghost"), /Unknown feature "ghost"/);
});

const source = [
  "keep 1",
  "// @feature:sandbox:begin",
  "sandbox line",
  "// @feature:tasks:begin",
  "tasks line",
  "// @feature:tasks:end",
  "// @feature:sandbox:end",
  "keep 2",
].join("\n");

test("markers are stripped and nothing else changes when every feature is kept", () => {
  assert.equal(
    cutRegions(source, new Set(), known, "a.ts"),
    "keep 1\nsandbox line\ntasks line\nkeep 2",
  );
});

test("a removed region disappears with its markers, and nested regions go with it", () => {
  assert.equal(cutRegions(source, new Set(["sandbox", "tasks"]), known, "a.ts"), "keep 1\nkeep 2");
  assert.equal(
    cutRegions(source, new Set(["tasks"]), known, "a.ts"),
    "keep 1\nsandbox line\nkeep 2",
  );
});

test("markers work in markdown comments", () => {
  const md = "a\n<!-- @feature:email:begin -->\nemail docs\n<!-- @feature:email:end -->\nb";
  assert.equal(cutRegions(md, new Set(["email"]), known, "a.md"), "a\nb");
});

test("unbalanced, mismatched and unknown markers are reported with file and line", () => {
  assert.throws(
    () => cutRegions("a\n// @feature:email:begin\nb", new Set(), known, "x.ts"),
    /x\.ts:2: begin marker for "email" is never closed/,
  );
  assert.throws(
    () => cutRegions("// @feature:email:end", new Set(), known, "x.ts"),
    /x\.ts:1: end marker for "email" without a begin/,
  );
  assert.throws(
    () => cutRegions("// @feature:email:begin\n// @feature:sandbox:end", new Set(), known, "x.ts"),
    /x\.ts:2: end marker for "sandbox" closes the region "email"/,
  );
  assert.throws(
    () => cutRegions("// @feature:ghost:begin\n// @feature:ghost:end", new Set(), known, "x.ts"),
    /unknown feature "ghost"/,
  );
});

test("cutting the last item of a JSONC list removes the comma before it", () => {
  const jsonc = [
    "{",
    '  "bindings": [',
    '    { "name": "A" },',
    "    // @feature:email:begin",
    '    { "name": "B" }',
    "    // @feature:email:end",
    "  ]",
    "}",
  ].join("\n");
  const cut = cutRegions(jsonc, new Set(["email"]), known, "w.jsonc");
  assert.equal(cut, ["{", '  "bindings": [', '    { "name": "A" }', "  ]", "}"].join("\n"));
  // The result must still parse (ignoring nothing: no comments are left).
  JSON.parse(cut);
  // Kept: the comma stays.
  assert.match(cutRegions(jsonc, new Set(), known, "w.jsonc"), /\{ "name": "A" \},\n/);
});

test("cutting a middle item keeps the surrounding commas", () => {
  const jsonc = [
    "{",
    '  "a": 1,',
    "  // @feature:email:begin",
    '  "b": 2,',
    "  // @feature:email:end",
    '  "c": 3',
    "}",
  ].join("\n");
  assert.deepEqual(JSON.parse(cutRegions(jsonc, new Set(["email"]), known, "w.jsonc")), {
    a: 1,
    c: 3,
  });
});

test("planFeatures deletes files, drops lines and strips markers across a project", async () => {
  const root = await makeFixture({
    "src/sandbox.ts": "s",
    "src/tasks.ts": "t",
    "src/keep.ts": "x\n// @feature:email:begin\nmail\n// @feature:email:end\ny",
    "src/both.ts": "// @feature:sandbox:begin\nsb\n// @feature:sandbox:end",
    "package.json": '{\n  "scripts": {\n    "dev": "d",\n    "dev:email": "e"\n  }\n}',
    "scripts/customize/features.md": "// @feature:ghost:begin",
  });
  roots.push(root);

  const plan = new Plan(root);
  const summary = await planFeatures(
    plan,
    manifest,
    ["sandbox", "tasks", "email"].filter((id) => id !== "email"),
  );
  assert.equal(await plan.exists("src/sandbox.ts"), false);
  assert.equal(await plan.exists("src/tasks.ts"), false);
  assert.equal(
    await plan.read("src/keep.ts"),
    "x\nmail\ny",
    "kept feature: markers stripped, content kept",
  );
  assert.equal(await plan.read("src/both.ts"), "", "removed feature: region gone");
  assert.equal(summary.filesDeleted, 2);

  const emailPlan = new Plan(root);
  const emailSummary = await planFeatures(emailPlan, manifest, ["email"]);
  assert.equal(await emailPlan.read("src/keep.ts"), "x\ny");
  assert.equal(emailSummary.linesDropped, 1);
  assert.doesNotMatch((await emailPlan.read("package.json")) ?? "", /dev:email/);
});

test("the marker scan does not look inside the tooling or the planning documents", () => {
  assert.equal(isMarkerSkipped("scripts/customize/features.ts"), true);
  assert.equal(isMarkerSkipped("openspec/changes/x/design.md"), true);
  assert.equal(isMarkerSkipped("apps/api/src/index.ts"), false);
});

// The balance test over the real repository: every marker is paired, belongs to a feature in the
// manifest, and every feature in the manifest is marked somewhere.
test("every marker in the repository is balanced and every manifest feature is marked", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const knownIds = new Set([...Object.keys(parsed.features), TEMPLATE_ONLY]);
  const plan = new Plan(REPO_ROOT);
  const seen = new Set<string>();
  for (const rel of await plan.list()) {
    if (isMarkerSkipped(rel)) continue;
    const text = await plan.read(rel);
    if (text === undefined) continue;
    // Throws with file and line on any unbalanced, mismatched or unknown marker.
    cutRegions(text, new Set(), knownIds, rel);
    for (const marker of markerIds(text)) seen.add(marker.id);
  }
  for (const id of Object.keys(parsed.features)) {
    assert.ok(seen.has(id), `feature "${id}" has no markers anywhere in the project`);
  }
});

test("every removeLines pattern in the manifest matches a line in its file", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const plan = new Plan(REPO_ROOT);
  for (const [id, feature] of Object.entries(parsed.features)) {
    for (const { file, pattern } of feature.removeLines) {
      const text = await plan.read(file);
      assert.ok(text !== undefined, `${id}: ${file} does not exist`);
      const re = new RegExp(pattern);
      assert.ok(
        text.split("\n").some((line) => re.test(line)),
        `${id}: pattern ${pattern} matches no line in ${file}`,
      );
    }
  }
});

test("every replacement pattern in the manifest matches its file", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const plan = new Plan(REPO_ROOT);
  for (const [id, feature] of Object.entries(parsed.features)) {
    for (const { file, pattern } of feature.replacements) {
      const text = await plan.read(file);
      assert.ok(
        text !== undefined && new RegExp(pattern).test(text),
        `${id}: ${pattern} matches nothing in ${file}`,
      );
    }
  }
});

test("every path the manifest deletes exists", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const plan = new Plan(REPO_ROOT);
  for (const [id, feature] of Object.entries(parsed.features)) {
    for (const path of feature.delete)
      assert.ok(await plan.exists(path), `${id}: ${path} does not exist`);
  }
});

// Biome sorts imports and exports and carries comments along with the statement they precede, so a
// marker next to one gets separated from its partner. Those lines are removed with `removeLines`.
test("no marker sits next to an import or export statement", async () => {
  const plan = new Plan(REPO_ROOT);
  const statement = /^\s*(import\b|export\s+(\{|\*|type\s*\{)|\}\s+from\b)/;
  for (const rel of await plan.list()) {
    if (isMarkerSkipped(rel) || !/\.(ts|tsx)$/.test(rel)) continue;
    const lines = ((await plan.read(rel)) ?? "").split("\n");
    lines.forEach((line, index) => {
      if (!/@feature:[a-z0-9-]+:(begin|end)/.test(line)) return;
      for (const neighbour of [lines[index - 1], lines[index + 1]]) {
        assert.ok(
          neighbour === undefined || !statement.test(neighbour),
          `${rel}:${index + 1}: a marker must not touch an import or export; use removeLines`,
        );
      }
    });
  }
});

// Feature removal applied to the real repository files, in memory only.
async function removeFromRepo(...ids: string[]): Promise<Plan> {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const plan = new Plan(REPO_ROOT);
  await planFeatures(plan, parsed, resolveRemoval(parsed, ids).removed);
  return plan;
}

const CONFIG = "apps/api/cloudflare.config.ts";

test("removing the sandbox leaves no CodeSandbox class, container or Docker setting", async () => {
  const plan = await removeFromRepo("sandbox");
  const config = (await plan.read(CONFIG)) ?? "";
  assert.doesNotMatch(config, /CodeSandbox|sandbox|defineContainer|containers/);
  assert.match(config, /Conversation: exports\.durableObject/);
  assert.match(config, /import \{ bindings, defineConfig, exports \} from "cf\/config";/);
  assert.doesNotMatch((await plan.read("apps/api/src/env.ts")) ?? "", /CodeSandbox/);
  assert.doesNotMatch((await plan.read("apps/api/wrangler.config.ts")) ?? "", /Containers/);
  assert.doesNotMatch((await plan.read("apps/api/vitest.config.ts")) ?? "", /containers/);
});

test("removing agent tasks alone keeps the sandbox and drops only the Workflow", async () => {
  const plan = await removeFromRepo("agent-tasks");
  const config = (await plan.read(CONFIG)) ?? "";
  assert.doesNotMatch(config, /AgentTaskWorkflow|AGENT_TASK|agentTask|workflow/);
  assert.match(config, /CodeSandbox/);
  assert.equal(await plan.exists("apps/api/src/routes/sandbox.ts"), true);
  assert.equal(await plan.exists("apps/api/src/routes/tasks.ts"), false);
});

test("removing email drops the binding and the sender variable", async () => {
  const config = (await (await removeFromRepo("email")).read(CONFIG)) ?? "";
  assert.doesNotMatch(config, /sendEmail|EMAIL_FROM/);
});

test("removing social login touches no binding and leaves the capability response typed", async () => {
  const plan = await removeFromRepo("social-login");
  const auth = (await plan.read("apps/api/src/lib/auth.ts")) ?? "";
  assert.doesNotMatch(auth, /GITHUB_CLIENT|GOOGLE_CLIENT/);
  assert.match(auth, /export type SocialProviderId/);
  assert.doesNotMatch((await plan.read("apps/api/.dev.vars.example")) ?? "", /GITHUB_|GOOGLE_/);
});

test("removing the chat demo deletes the page, its links and the sign-in default", async () => {
  const plan = await removeFromRepo("chat-demo");
  assert.doesNotMatch((await plan.read("apps/web/src/routes/__root.tsx")) ?? "", /to="\/chat"/);
  assert.doesNotMatch((await plan.read("apps/web/src/routes/index.tsx")) ?? "", /Try the Chat/);
  const signIn = (await plan.read("apps/web/src/routes/sign-in.tsx")) ?? "";
  assert.match(signIn, /redirect = "\/"/);
  assert.doesNotMatch(signIn, /"\/chat"/);
});

test("no marker comment survives a removal, whichever features are kept", async () => {
  const combos = [
    [],
    ["sandbox"],
    ["email", "social-login"],
    ["chat-demo"],
    ["sandbox", "agent-tasks", "email", "social-login", "chat-demo"],
  ];
  for (const ids of combos) {
    const plan = await removeFromRepo(...ids);
    for (const rel of await plan.list()) {
      if (isMarkerSkipped(rel)) continue;
      const text = await plan.read(rel);
      if (text === undefined) continue;
      assert.equal(
        markerIds(text).length,
        0,
        `${rel} still has markers after removing [${ids.join(", ")}]`,
      );
    }
  }
});

test("docs/customizing.md lists exactly the features in the manifest", async () => {
  const parsed = parseManifest(
    await readFile(join(REPO_ROOT, "scripts/customize/features.json"), "utf8"),
  );
  const doc = await readFile(join(REPO_ROOT, "docs/customizing.md"), "utf8");
  const section = doc.slice(doc.indexOf("## Choose features"));
  const listed = [...section.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(listed, Object.keys(parsed.features));
});
