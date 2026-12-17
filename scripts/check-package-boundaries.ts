import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Workspace packages are building blocks: they never depend on an application. Apps compose
// packages, not the other way round. Biome's `noRestrictedImports` override for `packages/**`
// catches this in editors; this check also covers `package.json` and relative paths.
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const SKIPPED_DIRS = new Set(["node_modules", "dist", ".wrangler", ".cloudflare", "coverage"]);
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
// `import x from "s"`, `export … from "s"`, `import "s"`, `import("s")`, `require("s")`.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'])([^"'\n]+)\1/g;

export interface BoundaryProblem {
  file: string;
  message: string;
}

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else if (SOURCE_FILE.test(entry.name)) files.push(path);
  }
  return files;
}

async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function subdirs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory()).map((e) => join(dir, e.name));
}

export async function checkBoundaries(root: string): Promise<BoundaryProblem[]> {
  const problems: BoundaryProblem[] = [];
  const appsDir = join(root, "apps");
  const appNames = new Set<string>();
  for (const dir of await subdirs(appsDir)) {
    const name = (await readJson(join(dir, "package.json")))?.name;
    if (typeof name === "string") appNames.add(name);
  }
  const isAppSpecifier = (spec: string) =>
    [...appNames].some((name) => spec === name || spec.startsWith(`${name}/`));

  for (const pkgDir of await subdirs(join(root, "packages"))) {
    const manifestPath = join(pkgDir, "package.json");
    const manifest = await readJson(manifestPath);
    if (manifest) {
      for (const field of DEP_FIELDS) {
        const deps = manifest[field];
        if (!deps || typeof deps !== "object") continue;
        for (const dep of Object.keys(deps)) {
          if (appNames.has(dep)) {
            problems.push({
              file: relative(root, manifestPath),
              message: `${field} lists the application "${dep}". Packages must not depend on apps.`,
            });
          }
        }
      }
    }

    for (const file of await walk(pkgDir)) {
      const text = await readFile(file, "utf8");
      for (const match of text.matchAll(SPECIFIER)) {
        const spec = match[2] ?? "";
        let bad = isAppSpecifier(spec);
        if (!bad && spec.startsWith(".")) {
          const target = resolve(dirname(file), spec);
          bad = target === appsDir || target.startsWith(appsDir + sep);
        }
        if (bad) {
          problems.push({
            file: relative(root, file),
            message: `imports "${spec}". Packages must not import from apps; pass what they need in as options.`,
          });
        }
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  checkBoundaries(REPO_ROOT).then(
    (problems) => {
      for (const p of problems) console.error(`${p.file}: ${p.message}`);
      if (problems.length > 0) {
        console.error(`Package boundary check failed (${problems.length}).`);
        process.exitCode = 1;
      }
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    },
  );
}
