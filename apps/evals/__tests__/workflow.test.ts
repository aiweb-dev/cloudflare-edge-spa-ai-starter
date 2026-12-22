import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const path = fileURLToPath(new URL("../../../.github/workflows/evals.yml", import.meta.url));
const text = readFileSync(path, "utf8");
const workflow = parse(text) as {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; permissions?: Record<string, string> }>;
};

describe("evals workflow", () => {
  it("only runs on manual dispatch and pull requests (never push, schedule or pull_request_target)", () => {
    expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "workflow_dispatch"]);
  });

  it("the pull request check is off unless EVALS_ON_PR is set", () => {
    expect(workflow.jobs["pull-request"]?.if).toContain("vars.EVALS_ON_PR == 'true'");
  });

  it("only the pull request job can write pull request comments", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.jobs["pull-request"]?.permissions?.["pull-requests"]).toBe("write");
    expect(workflow.jobs.manual?.permissions).toBeUndefined();
  });

  it("only triggers for the files that change what the evals measure", () => {
    const paths = (workflow.on.pull_request as { paths: string[] }).paths;
    expect(paths).toEqual(
      expect.arrayContaining([
        "apps/api/src/prompts.ts",
        "packages/shared/src/schemas/chat.ts",
        "packages/ai-chat/src/context.ts",
        "apps/evals/**",
      ]),
    );
    expect(paths.some((p) => p.startsWith("apps/web"))).toBe(false);
  });

  it("pins every action to a commit SHA", () => {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });

  it("runs evals through --dir (--filter turns promptfoo's exit code 100 into 1)", () => {
    expect(text).toContain("pnpm --dir apps/evals run eval -- -o");
    expect(text).not.toContain("--filter @cf-ai-spa/evals");
  });

  it("judges a run by its results file, not by promptfoo's exit code", () => {
    for (const file of ["results", "head"]) {
      expect(text).toContain(`if [ ! -s "$RUNNER_TEMP/${file}.json" ]`);
    }
  });

  it("reads a dedicated eval token, never the deploy token", () => {
    expect(text).toContain("secrets.EVALS_CLOUDFLARE_API_TOKEN");
    expect(text).not.toMatch(/secrets\.CLOUDFLARE_API_TOKEN\b/);
  });

  it("skips (does not fail) when credentials are unavailable", () => {
    expect(text).toContain("::notice::Evals skipped");
    expect(text).toContain("steps.gate.outputs.ready == 'true'");
  });

  it("the default CI workflow needs no eval secrets", () => {
    const ci = readFileSync(
      fileURLToPath(new URL("../../../.github/workflows/ci.yml", import.meta.url)),
      "utf8",
    );
    expect(ci).not.toMatch(/CLOUDFLARE_API_TOKEN|AI_GATEWAY_ID|evals/);
  });
});
