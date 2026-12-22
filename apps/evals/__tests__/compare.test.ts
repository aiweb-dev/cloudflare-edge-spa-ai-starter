import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMENT_MARKER, parseResults, renderComparison } from "../compare.ts";

type Row = [provider: string, name: string, state: "pass" | "fail" | "error"];

function file(rows: Row[]) {
  return {
    results: {
      results: rows.map(([provider, name, state], testIdx) => ({
        provider: { label: provider },
        testIdx,
        testCase: { description: name },
        success: state === "pass",
        error: state === "error" ? "boom" : null,
      })),
    },
  };
}

const head = parseResults(
  file([
    ["glm", "code", "pass"],
    ["glm", "table", "pass"],
    ["oss", "code", "fail"],
    ["oss", "table", "error"],
  ]),
);
const base = parseResults(
  file([
    ["glm", "code", "pass"],
    ["glm", "table", "fail"],
    ["oss", "code", "pass"],
    ["oss", "table", "pass"],
  ]),
);

describe("compare", () => {
  it("parses rows into per-provider case statuses", () => {
    expect(head.get("glm")?.get("table")).toBe("pass");
    expect(head.get("oss")?.get("table")).toBe("error");
  });

  it("shows base and head pass rates and which cases changed", () => {
    const md = renderComparison(head, base);
    expect(md).toContain(COMMENT_MARKER);
    expect(md).toContain("| glm | 50% (1/2) | 100% (2/2) |");
    expect(md).toContain("| oss | 100% (2/2) | 0% (0/2) ⚠️ 1 error |");
    expect(md).toContain("✅ fixed: glm: table (fail → pass)");
    expect(md).toContain("❌ regressed: oss: code (pass → fail)");
  });

  it("says there is no baseline when the base has no results", () => {
    const md = renderComparison(head);
    expect(md).toContain("No baseline");
    expect(md).toContain("| glm | 100% (2/2) |");
    expect(md).not.toContain("Changed cases");
  });

  it("handles an empty run", () => {
    expect(renderComparison(new Map())).toContain("No results");
  });

  it("CLI treats a missing base file as no baseline", () => {
    const dir = mkdtempSync(join(tmpdir(), "evals-compare-"));
    const headFile = join(dir, "head.json");
    writeFileSync(headFile, JSON.stringify(file([["glm", "code", "pass"]])));
    const script = fileURLToPath(new URL("../compare.ts", import.meta.url));
    const result = spawnSync(process.execPath, [script, headFile, join(dir, "missing.json")], {
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("No baseline");
  });
});
