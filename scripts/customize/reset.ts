import type { Plan } from "./plan.ts";

export interface ResetOptions {
  // Initialize a git repository when the project has none.
  git: boolean;
  // Keep the OpenSpec workflow files (without this repository's own changes).
  openspec: boolean;
}

// Local, untracked or template-only paths that a new project must not inherit.
const TEMPLATE_ONLY_PATHS = [
  ".claude/settings.local.json",
  ".playwright-mcp",
  // The customize tooling deletes itself once it has run.
  "docs/customizing.md",
  "scripts/customize",
  // The scaffold CI matrix that proves the customize scripts work.
  "scripts/ci",
  ".github/workflows/scaffold.yml",
  ".github/workflows/release.yml",
  // Contributor notes for the template itself.
  "CONTRIBUTING.md",
];

const OPENSPEC_WORKFLOW_PATHS = ["openspec", ".claude/commands/opsx"];

function topLevelDirs(files: readonly string[], prefix: string): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    if (!file.startsWith(prefix)) continue;
    const name = file.slice(prefix.length).split("/")[0];
    if (name) dirs.add(`${prefix}${name}`);
  }
  return [...dirs].sort();
}

export interface ResetSummary {
  deleted: string[];
}

/**
 * Plans the removal of everything that belongs to the template repository rather than to a new
 * project: its planning state, local agent settings, the create tooling and the customize scripts
 * themselves. It never touches an existing `.git` directory, because in a copy made with
 * "Use this template" the history is the user's own.
 */
export async function planReset(plan: Plan, options: ResetOptions): Promise<ResetSummary> {
  const files = await plan.list();
  const deleted: string[] = [];
  const remove = (rel: string): void => {
    plan.delete(rel);
    deleted.push(rel);
  };

  for (const rel of TEMPLATE_ONLY_PATHS) {
    if (await plan.exists(rel)) remove(rel);
  }
  // The published create package lives in this repository and must not ship in the project.
  for (const rel of topLevelDirs(files, "packages/")) {
    if (/^packages\/create-/.test(rel)) remove(rel);
  }

  if (options.openspec) {
    // Keep the workflow, drop this repository's own changes (including the archive).
    for (const rel of topLevelDirs(files, "openspec/changes/")) remove(rel);
    if (await plan.exists("openspec/changes")) plan.write("openspec/changes/.gitkeep", "");
  } else {
    for (const rel of OPENSPEC_WORKFLOW_PATHS) {
      if (await plan.exists(rel)) remove(rel);
    }
    for (const rel of topLevelDirs(files, ".claude/skills/")) {
      if (/^\.claude\/skills\/openspec-/.test(rel)) remove(rel);
    }
  }

  const pkg = await plan.read("package.json");
  if (pkg !== undefined && /^\s*"customize":/m.test(pkg)) {
    plan.write(
      "package.json",
      pkg
        .split("\n")
        .filter((line) => !/^\s*"customize":/.test(line))
        .join("\n"),
    );
  }

  if (options.git && !(await plan.exists(".git"))) {
    plan.run({ command: "git", args: ["init", "-q"], description: "git init" });
  }
  return { deleted };
}
