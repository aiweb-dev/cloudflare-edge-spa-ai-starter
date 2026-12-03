## What and why

<!-- A sentence or two. -->

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
- [ ] A new binding or variable is in **all three** `wrangler.jsonc` blocks (top level, `env.staging`, `env.staging.previews`) and in `apps/api/src/env.ts`.
- [ ] A new migration is a new numbered file; no applied migration was edited.
<!-- @feature:template:begin -->
- [ ] Code for an optional feature (`sandbox`, `agent-tasks`, `email`, `social-login`) is still removable: markers or manifest patterns cover it (see `CONTRIBUTING.md`, and `scripts/customize/features.test.ts` for the marker checks).
- [ ] A new optional feature has a manifest entry, a row in `docs/customizing.md` and a cell in `.github/workflows/scaffold.yml`.
<!-- @feature:template:end -->
