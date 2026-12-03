import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export interface ReleaseProblem {
  message: string;
}

/**
 * A release is a git tag `vX.Y.Z` whose version equals the create package's version, so that the
 * published package always fetches the template at exactly that tag.
 */
export function checkRelease(tag: string, version: string): ReleaseProblem[] {
  const problems: ReleaseProblem[] = [];
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    problems.push({ message: `The tag "${tag}" must look like v1.2.3.` });
  }
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    problems.push({
      message: `The package version "${version}" must look like 1.2.3 (no pre-release suffix).`,
    });
  }
  if (problems.length === 0 && tag !== `v${version}`) {
    problems.push({
      message: `The tag ${tag} does not match the package version ${version}. Bump packages/create-cf-edge-spa/package.json to ${tag.slice(1)}, or tag v${version}.`,
    });
  }
  if (version === "0.0.0") {
    problems.push({ message: "0.0.0 is the development placeholder and cannot be released." });
  }
  return problems;
}

async function cli(argv: readonly string[]): Promise<number> {
  const tag = argv[0];
  if (!tag) {
    console.error("usage: release-check.ts <tag>");
    return 2;
  }
  const pkg = JSON.parse(
    await readFile(join(REPO_ROOT, "packages/create-cf-edge-spa/package.json"), "utf8"),
  ) as { version: string };
  const problems = checkRelease(tag, pkg.version);
  for (const problem of problems) console.error(problem.message);
  if (problems.length === 0)
    console.log(`Releasing create-cf-edge-spa ${pkg.version} from ${tag}.`);
  return problems.length === 0 ? 0 : 1;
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
