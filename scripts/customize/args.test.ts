import assert from "node:assert/strict";
import { test } from "node:test";
import { FLAGS, helpText, parseCustomizeArgs } from "./args.ts";

test("--help lists every flag", () => {
  const help = helpText();
  for (const flag of FLAGS) assert.match(help, new RegExp(`--${flag.name}\\b`));
});

test("flags map onto options with the documented defaults", () => {
  const defaults = parseCustomizeArgs([]);
  assert.deepEqual(defaults, {
    dir: undefined,
    name: undefined,
    features: undefined,
    noPrompt: false,
    dryRun: false,
    git: true,
    openspec: true,
    forceTemplateSource: false,
    help: false,
  });

  const set = parseCustomizeArgs([
    "--name",
    "acme-chat",
    "--features",
    "email,social-login",
    "--no-prompt",
    "--dry-run",
    "--no-git",
    "--no-openspec",
    "--dir",
    "/tmp/x",
  ]);
  assert.equal(set.name, "acme-chat");
  assert.equal(set.features, "email,social-login");
  assert.equal(set.noPrompt, true);
  assert.equal(set.dryRun, true);
  assert.equal(set.git, false);
  assert.equal(set.openspec, false);
  assert.equal(set.dir, "/tmp/x");
});

test("unknown flags are rejected", () => {
  assert.throws(() => parseCustomizeArgs(["--nope"]));
});
