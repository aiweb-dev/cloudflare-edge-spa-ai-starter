# Customizing the template

The template ships with the name `cf-ai-spa` (and its display form `CF AI SPA`). These scripts turn a fresh copy into your project. `npm create <name> my-app` runs them for you; use this page if you cloned the repository or started from GitHub's "Use this template" instead.

Run everything from the project root, on Node 26 or later. `pnpm customize` never talks to Cloudflare.

> `pnpm customize` refuses to run in a checkout of the template repository itself, because it renames files and removes its own scripts. Run it in your own copy.

## Rename the project

```bash
pnpm customize --name acme-chat
```

The name must be 2–44 characters: lowercase letters, digits and single hyphens, starting with a letter. The limit comes from the longest name derived from it (`<name>-staging-agent-task`, which must stay within Cloudflare's 63-character limit).

The rename replaces `cf-ai-spa` everywhere it appears: Worker, Workflow, container, bucket, database and AI Gateway names in `apps/api/cloudflare.config.ts`, the `@cf-ai-spa/*` workspace packages and their imports, tests and docs. `CF AI SPA` becomes a title made from the name (`Acme Chat`), in the page title, the header, the README heading and the email sender name.

Afterwards it scans the whole project for the old name and fails, listing each file and line, if any is left. A failed run changes nothing.

Run `pnpm install` next. It regenerates the lockfile for the new package names.

### Preview first

```bash
pnpm customize --name acme-chat --dry-run
```

`--dry-run` prints every file that would change and writes nothing.

### Non-interactive use

Every question has a flag, so scripts and coding agents never need to answer a prompt:

```bash
pnpm customize --name acme-chat --no-prompt
```

With `--no-prompt`, a missing required value is an error that names the flag. Run `pnpm customize --help` for the full list.

### Running it twice

The rename is idempotent. Running it again with the same name reports `Nothing to do.`

## Choose features

Six parts of the template are optional. `--features` lists the ones to **keep**: a comma-separated list, `all` (the default) or `none`.

| Feature | What it is | Depends on |
|---|---|---|
| `sandbox` | Per-user code execution in a container: the `CodeSandbox` Durable Object, its container, and `POST /api/sandbox/exec`. Needs the Workers Paid plan. | none |
| `agent-tasks` | Durable generate, run and save tasks: the `AgentTaskWorkflow` and `/api/tasks`. | `sandbox` |
| `email` | Verification and password-reset emails through the Email Service binding. | none |
| `social-login` | GitHub and Google sign-in, enabled when their credentials are set. | none |
| `chat-demo` | The `/chat` page with its nav and home links. The chat API and the shared AI components stay. | none |
| `evals` | LLM evals and trace export: `apps/evals` (promptfoo chat evals through your AI Gateway, `pnpm eval`, an opt-in judge and red team), the `Evals` workflow, and the optional OTLP export of traces and logs to a destination such as Braintrust. AI run telemetry stays. | none |

```bash
pnpm customize --name acme-chat --features email
```

Removing a feature also removes every feature that depends on it, and the plan says so before changing anything. In the example above, `sandbox` goes and takes `agent-tasks` with it, because agent tasks run their code in the sandbox.

A removal deletes the feature's files, its bindings, variables and exports in `apps/api/cloudflare.config.ts` (for every mode and Previews), its typed environment entries, routes, tests, shared schemas and documentation. The sign-in page reads which sign-in methods the server offers, so removed methods simply never appear.

Use `--dry-run` to see exactly which files are deleted and which are edited. Run `pnpm install` afterwards, then `pnpm lint:fix` to let Biome tidy the formatting of the edited files.
