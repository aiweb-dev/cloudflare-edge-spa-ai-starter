import { existsSync, readFileSync } from "node:fs";

// Turns promptfoo result files (`promptfoo eval -o results.json`) into the Markdown the eval
// workflow posts on a pull request (head, with the base branch's results for comparison) or
// writes to the job summary (head only):
//
//   node compare.ts <head.json> [<base.json>]
//
// A missing or unreadable base file means "no baseline".

export const COMMENT_MARKER = "<!-- evals-comment -->";

export type Status = "pass" | "fail" | "error";
// provider label → case description → status
export type Results = Map<string, Map<string, Status>>;

interface PromptfooRow {
  provider?: { label?: string; id?: string };
  success?: boolean;
  error?: string | null;
  testIdx?: number;
  testCase?: { description?: string };
}

export function parseResults(json: unknown): Results {
  const rows = ((json as { results?: { results?: PromptfooRow[] } })?.results?.results ??
    []) as PromptfooRow[];
  const out: Results = new Map();
  for (const row of rows) {
    const provider = row.provider?.label || row.provider?.id || "unknown";
    const name = row.testCase?.description || `case ${row.testIdx ?? "?"}`;
    const status: Status = row.error ? "error" : row.success ? "pass" : "fail";
    if (!out.has(provider)) out.set(provider, new Map());
    out.get(provider)?.set(name, status);
  }
  return out;
}

function counts(cases: Map<string, Status> | undefined) {
  let pass = 0;
  let total = 0;
  let errors = 0;
  for (const status of cases?.values() ?? []) {
    total++;
    if (status === "pass") pass++;
    if (status === "error") errors++;
  }
  return { pass, total, errors };
}

const pct = (pass: number, total: number) =>
  total === 0 ? "n/a" : `${Math.round((pass / total) * 100)}%`;

const fmt = (c: { pass: number; total: number }) =>
  `${pct(c.pass, c.total)} (${c.pass}/${c.total})`;

export function renderComparison(head: Results, base?: Results): string {
  const lines: string[] = [COMMENT_MARKER, "## Chat eval results", ""];
  if (head.size === 0) {
    lines.push("No results: the eval run produced no rows.");
    return `${lines.join("\n")}\n`;
  }
  if (!base) {
    lines.push(
      "_No baseline: the base branch has no eval results, so only this branch is shown._",
      "",
    );
  }

  lines.push(
    base ? "| Model | Base | This PR |" : "| Model | Pass rate |",
    base ? "|---|---|---|" : "|---|---|",
  );
  for (const [provider, cases] of head) {
    const h = counts(cases);
    const note = h.errors > 0 ? ` ⚠️ ${h.errors} error${h.errors > 1 ? "s" : ""}` : "";
    lines.push(
      base
        ? `| ${provider} | ${base.has(provider) ? fmt(counts(base.get(provider))) : "n/a"} | ${fmt(h)}${note} |`
        : `| ${provider} | ${fmt(h)}${note} |`,
    );
  }

  const changes: string[] = [];
  const failing: string[] = [];
  for (const [provider, cases] of head) {
    for (const [name, status] of cases) {
      if (status !== "pass") failing.push(`- ${provider}: ${name} (${status})`);
      const before = base?.get(provider)?.get(name);
      if (base && before && before !== status) {
        const icon = status === "pass" ? "✅ fixed" : "❌ regressed";
        changes.push(`- ${icon}: ${provider}: ${name} (${before} → ${status})`);
      }
    }
  }
  if (base) {
    lines.push(
      "",
      "### Changed cases",
      ...(changes.length ? changes : ["No case changed status."]),
    );
  }
  if (failing.length)
    lines.push(
      "",
      "<details><summary>Cases not passing</summary>",
      "",
      ...failing,
      "",
      "</details>",
    );
  lines.push(
    "",
    "_Model outputs vary between runs; treat single-case flips as signals, not verdicts._",
  );
  return `${lines.join("\n")}\n`;
}

function load(path: string | undefined): Results | undefined {
  if (!path || !existsSync(path)) return undefined;
  try {
    return parseResults(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return undefined;
  }
}

if (import.meta.main) {
  const [headPath, basePath] = process.argv.slice(2);
  const head = load(headPath);
  if (!head) {
    console.error(
      "usage: node compare.ts <head.json> [<base.json>]  (head.json missing or invalid)",
    );
    process.exit(1);
  }
  process.stdout.write(renderComparison(head, load(basePath)));
}
