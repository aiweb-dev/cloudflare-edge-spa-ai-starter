import { parseArgs } from "node:util";

interface FlagSpec {
  name: string;
  type: "string" | "boolean";
  // Shown in `--help` after the flag name for string flags.
  value?: string;
  description: string;
}

// The single source of truth for flags: `parseArgs` options and `--help` are both derived from it.
export const FLAGS: readonly FlagSpec[] = [
  {
    name: "name",
    type: "string",
    value: "<name>",
    description: "Project name (lowercase letters, digits, hyphens).",
  },
  {
    name: "features",
    type: "string",
    value: "<list>",
    description: "Features to keep: a comma-separated list, `all` (default) or `none`.",
  },
  {
    name: "no-prompt",
    type: "boolean",
    description: "Never ask questions; fail if a required value is missing.",
  },
  { name: "dry-run", type: "boolean", description: "Print every change and run nothing." },
  { name: "no-git", type: "boolean", description: "Do not initialize a git repository." },
  { name: "no-openspec", type: "boolean", description: "Also remove the OpenSpec workflow files." },
  {
    name: "dir",
    type: "string",
    value: "<path>",
    description: "Project directory to customize (default: current directory).",
  },
  {
    name: "force-template-source",
    type: "boolean",
    description: "Run even though this looks like the template repository itself (destructive).",
  },
  { name: "help", type: "boolean", description: "Show this help." },
];

export interface CustomizeOptions {
  dir: string | undefined;
  name: string | undefined;
  features: string | undefined;
  noPrompt: boolean;
  dryRun: boolean;
  git: boolean;
  openspec: boolean;
  forceTemplateSource: boolean;
  help: boolean;
}

export function parseCustomizeArgs(argv: readonly string[]): CustomizeOptions {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: Object.fromEntries(
      FLAGS.map((flag) => [
        flag.name,
        flag.name === "help" ? { type: "boolean" as const, short: "h" } : { type: flag.type },
      ]),
    ),
  });
  return {
    dir: values.dir as string | undefined,
    name: values.name as string | undefined,
    features: values.features as string | undefined,
    noPrompt: values["no-prompt"] === true,
    dryRun: values["dry-run"] === true,
    git: values["no-git"] !== true,
    openspec: values["no-openspec"] !== true,
    forceTemplateSource: values["force-template-source"] === true,
    help: values.help === true,
  };
}

export function helpText(): string {
  const rows = FLAGS.map((flag) => {
    const label = `--${flag.name}${flag.value ? ` ${flag.value}` : ""}`;
    return `  ${label.padEnd(28)}${flag.description}`;
  });
  return ["Usage: pnpm customize [flags]", "", "Flags:", ...rows, ""].join("\n");
}
