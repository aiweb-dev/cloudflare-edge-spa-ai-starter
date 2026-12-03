import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { main as customize } from "../customize/index.ts";
import { processIo } from "../customize/io.ts";
import { TEMPLATE } from "../customize/template.ts";

const run = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The files a release archive would contain: tracked files plus new files that are not ignored. */
export async function projectFiles(root: string): Promise<string[]> {
  const { stdout } = await run(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout.split("\0").filter(Boolean);
}

/** Copies the checkout to `out`, then customizes the copy exactly as `npm create` would. */
export async function scaffold(options: {
  out: string;
  features: string;
  name?: string;
}): Promise<number> {
  await rm(options.out, { recursive: true, force: true });
  await mkdir(options.out, { recursive: true });
  for (const rel of await projectFiles(REPO_ROOT)) {
    const source = join(REPO_ROOT, rel);
    const target = join(options.out, rel);
    await mkdir(dirname(target), { recursive: true });
    // A file deleted in the working tree but still listed by git is skipped.
    await cp(source, target).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
    });
  }
  return customize(
    [
      "--dir",
      options.out,
      "--name",
      options.name ?? "matrix-app",
      "--features",
      options.features,
      "--no-prompt",
    ],
    processIo,
  );
}

export interface Stray {
  file: string;
  line: number;
}

/** Fails a scaffold check when the template name survived anywhere in the project. */
export async function findTemplateName(dir: string): Promise<Stray[]> {
  const { stdout } = await run("git", [
    "-C",
    dir,
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  ]).catch(() => ({ stdout: "" }));
  const strays: Stray[] = [];
  const pattern = new RegExp(`${TEMPLATE.name}|cf[- ]ai[- ]spa`, "i");
  for (const rel of stdout.split("\0").filter(Boolean)) {
    if (rel === "pnpm-lock.yaml") continue;
    let text: string;
    try {
      text = await readFile(join(dir, rel), "utf8");
    } catch {
      continue;
    }
    text.split("\n").forEach((line, index) => {
      if (pattern.test(line)) strays.push({ file: rel, line: index + 1 });
    });
  }
  return strays;
}

async function cli(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      out: { type: "string" },
      features: { type: "string", default: "all" },
      "check-name": { type: "boolean" },
    },
  });
  if (!values.out) {
    console.error("--out <dir> is required");
    return 2;
  }
  const out = resolve(values.out);
  if (values["check-name"]) {
    const strays = await findTemplateName(out);
    for (const s of strays) console.error(`template name left in ${s.file}:${s.line}`);
    return strays.length > 0 ? 1 : 0;
  }
  return scaffold({ out, features: values.features ?? "all" });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    },
  );
}
