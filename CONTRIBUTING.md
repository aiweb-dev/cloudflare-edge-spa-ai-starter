# Contributing to the template

This repository is a starter template. Most people use it through `npm create cf-edge-spa@latest`, which copies it, renames it and removes the optional features they don't want. Changes here have to keep that working.

## Set up

```bash
pnpm install
pnpm local:setup     # apps/api/.dev.vars with a generated secret, local database
pnpm local:doctor    # explains what is wrong, and how to fix it
pnpm dev
```

`pnpm lint`, `pnpm typecheck` and `pnpm test` are what CI runs. Node 26 or later and pnpm 12 are required.

## Optional features

`sandbox`, `agent-tasks`, `email` and `social-login` can be removed by `pnpm customize` (and so by the create command). The rules that keep them removable:

- Everything a feature touches is either between `@feature:<id>:begin` and `@feature:<id>:end` comment lines, or matched by a `removeLines` or `replacements` entry in `scripts/customize/features.json`.
- **A marker never goes on or inside an `import` or `export` statement**, because Biome's `organizeImports` reorders those and separates a marker from its partner. Use `removeLines` for them.
- A binding or variable exists once in `apps/api/cloudflare.config.ts` (one `env` object for every mode), plus its per-stage values in the `Stage` records. Mark each of them.
- A new optional feature needs a manifest entry, its markers or patterns, a row in `docs/customizing.md` and a cell in `.github/workflows/scaffold.yml`.

`scripts/customize/features.test.ts` checks the markers (balanced, known, every manifest feature marked), every pattern, and that no marker survives a removal. To reproduce a failing scaffold cell locally:

```bash
scripts/ci/scaffold-check.sh "agent-tasks,email,social-login" /tmp/scaffold-no-sandbox   # the features to KEEP
```

## Releasing the create package

1. Set `version` in `packages/create-cf-edge-spa/package.json` to the new version, for example `1.2.0`, and merge it.
2. Push the tag `v1.2.0`. The tag must equal `v` plus the package version: a released package downloads the template at that same tag, so a given version always creates the same project.
3. `.github/workflows/release.yml` checks the tag, runs the tests, builds and publishes with provenance. There is no npm token: the package must be configured once on npmjs.com as a Trusted Publisher for this repository and workflow file.

To roll back, deprecate the version on npm (`npm deprecate create-cf-edge-spa@1.2.0 "reason"`) and release a fixed one. Run the workflow manually (Actions, Release, with "publish" off) to see every step except the publish.
