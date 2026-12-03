import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type CustomizeOptions, helpText, parseCustomizeArgs } from "./args.ts";
import { featuresToRemove, parseManifest, planFeatures, resolveRemoval } from "./features.ts";
import { isTemplateSource } from "./guard.ts";
import { type Io, processIo, say } from "./io.ts";
import { Plan } from "./plan.ts";
import { MissingValuesError, Prompter } from "./prompt.ts";
import { findLeftovers, planRename, validateName } from "./rename.ts";
import { planReset } from "./reset.ts";

export async function main(argv: readonly string[], io: Io = processIo): Promise<number> {
  let options: CustomizeOptions;
  try {
    options = parseCustomizeArgs(argv);
  } catch (err) {
    say(io.stderr, `${(err as Error).message}\n\n${helpText()}`);
    return 2;
  }
  if (options.help) {
    say(io.stdout, helpText());
    return 0;
  }

  const root = resolve(options.dir ?? process.cwd());

  if (!options.forceTemplateSource && (await isTemplateSource(root))) {
    say(
      io.stderr,
      [
        `Refusing to customize ${root}: it is a checkout of the template repository itself.`,
        "Customizing renames files, deletes planning state and removes these scripts.",
        "Use `npm create <name> my-app`, or copy the directory elsewhere first.",
        "Pass --force-template-source only if you really mean it.",
      ].join("\n"),
    );
    return 1;
  }

  // Collect every answer before planning, so a missing value fails with nothing changed.
  const prompter = new Prompter({
    noPrompt: options.noPrompt,
    input: io.stdin,
    output: io.stdout,
  });
  let name: string | undefined;
  try {
    name = await prompter.text({
      flag: "name",
      message: "Project name",
      value: options.name,
      validate: validateName,
    });
    prompter.assertComplete();
  } catch (err) {
    say(io.stderr, (err as Error).message);
    return err instanceof MissingValuesError ? 2 : 1;
  } finally {
    prompter.close();
  }
  if (name === undefined) return 2;

  let removal: ReturnType<typeof resolveRemoval>;
  const manifest = parseManifest(
    await readFile(join(dirname(fileURLToPath(import.meta.url)), "features.json"), "utf8"),
  );
  try {
    removal = resolveRemoval(manifest, featuresToRemove(manifest, options.features));
  } catch (err) {
    say(io.stderr, (err as Error).message);
    return 2;
  }
  for (const [id, because] of Object.entries(removal.cascaded)) {
    say(io.stdout, `Removing ${id} as well, because it depends on ${because}.`);
  }
  if (removal.removed.length > 0)
    say(io.stdout, `Removing features: ${removal.removed.join(", ")}`);

  const plan = new Plan(root);
  // Reset and features first: the rename then only sees the files that remain.
  await planReset(plan, { git: options.git, openspec: options.openspec });
  await planFeatures(plan, manifest, removal.removed);
  const rename = await planRename(plan, name);

  const leftovers = await findLeftovers(plan, name);
  if (leftovers.length > 0) {
    say(
      io.stderr,
      [
        "The template name would still appear after renaming. Nothing was changed.",
        ...leftovers.map((l) => `  ${l.file}${l.line > 0 ? `:${l.line}` : ""}  ${l.text}`),
      ].join("\n"),
    );
    return 1;
  }

  const lines = await plan.describe();
  if (options.dryRun) {
    say(io.stdout, lines.length > 0 ? lines.join("\n") : "Nothing to do.");
    return 0;
  }
  await plan.apply();
  say(
    io.stdout,
    lines.length > 0
      ? `Renamed to ${name}: ${rename.replacements} replacement(s) in ${rename.files} file(s). Run \`pnpm install\` next (it updates the lockfile).`
      : "Nothing to do.",
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    },
  );
}
