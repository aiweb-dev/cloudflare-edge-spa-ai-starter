import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type CreateDeps, type CreateOptions, create, spawnInherit } from "./create.ts";

const HELP = `Usage: npm create cf-edge-spa@latest <directory> [flags]

Creates a project from the Cloudflare edge SPA + AI starter template. Nothing is created in your
Cloudflare account.

Flags:
  --name <name>          Project name (default: the directory name, when valid).
  --features <list>      Features to keep: a comma-separated list, \`all\` (default) or \`none\`.
  --no-prompt            Never ask questions; fail if a required value is missing.
  --dry-run              Print everything that would happen and change nothing.
  --no-git               Do not initialize a git repository.
  --no-openspec          Also remove the OpenSpec workflow files.
  --no-install           Do not run pnpm install, the local setup or the formatter.
  --ref <ref>            Template tag, branch or commit (default: the tag for this version).
  --template-dir <path>  Use a local copy of the template instead of downloading it.
  --help                 Show this help.
`;

async function ownVersion(): Promise<string> {
  const path = fileURLToPath(new URL("../package.json", import.meta.url));
  return (JSON.parse(await readFile(path, "utf8")) as { version: string }).version;
}

function pnpmVersion(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("pnpm", ["--version"], (error, stdout) => resolve(error ? undefined : stdout.trim()));
  });
}

async function askDirectory(): Promise<string | undefined> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question("Project directory: ")).trim() || undefined;
  } finally {
    rl.close();
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        name: { type: "string" },
        features: { type: "string" },
        "no-prompt": { type: "boolean" },
        "dry-run": { type: "boolean" },
        "no-git": { type: "boolean" },
        "no-openspec": { type: "boolean" },
        "no-install": { type: "boolean" },
        ref: { type: "string" },
        "template-dir": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (err) {
    console.error(`${(err as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(HELP);
    return 0;
  }

  const noPrompt = values["no-prompt"] === true;
  let dir = positionals[0];
  if (dir === undefined) {
    if (noPrompt || !process.stdin.isTTY) {
      console.error(`Missing the project directory.\n\n${HELP}`);
      return 2;
    }
    dir = await askDirectory();
    if (dir === undefined) return 2;
  }

  const options: CreateOptions = {
    dir,
    name: values.name as string | undefined,
    features: values.features as string | undefined,
    ref: values.ref as string | undefined,
    templateDir: values["template-dir"] as string | undefined,
    noPrompt,
    dryRun: values["dry-run"] === true,
    git: values["no-git"] !== true,
    openspec: values["no-openspec"] !== true,
    install: values["no-install"] !== true,
  };
  const deps: CreateDeps = {
    run: spawnInherit,
    fetch,
    nodeVersion: process.versions.node,
    pnpmVersion,
    version: await ownVersion(),
    say: (text) => console.log(text),
    fail: (text) => console.error(text),
  };
  return create(options, deps);
}
