---
name: add-binding
description: Add a new Cloudflare binding (D1, KV, R2, Durable Object, etc.) to the Worker
---

## Add a Cloudflare Binding

The Worker is configured in `apps/api/cloudflare.config.ts` and managed with the `cf` CLI. There
is no `wrangler.jsonc`; translate Wrangler examples from product docs instead of adding one. Run
`cf` from `apps/api` (`pnpm --dir apps/api exec cf …` from the root). Creating a
resource touches the Cloudflare account: ask before doing it.

1. **Create the resource** (if it doesn't exist; production and staging each need their own):
   ```bash
   # D1 (prints the database id)
   pnpm exec cf d1 create --name <database-name>
   # KV (prints the namespace id)
   pnpm exec cf kv namespaces create --title <title>
   # R2
   pnpm exec cf r2 buckets create --name <bucket-name>
   ```
   For any other resource, find the command with `pnpm exec cf cli search "<task>"`.

2. **Add it to `apps/api/cloudflare.config.ts`**. Put the per-stage value (id or name) in the
   `Stage` interface and in both the `production` and `staging` records, then declare the binding
   once in `worker.env`:
   ```ts
   // Stage: newDb: { name: string; id: string };
   NEW_DB: bindings.d1(stage.newDb),
   ```
   A Durable Object class goes in `worker.exports` (`exports.durableObject({ storage: "sqlite" })`)
   and is used through `exports.<Class>` from `cloudflare:workers`, not an env binding; add it to
   `DurableClasses` in `apps/api/src/env.ts`.

3. **Add the TypeScript type to `apps/api/src/env.ts`**:
   ```typescript
   export interface Env {
     Bindings: {
       // ... existing bindings
       NEW_DB: D1Database; // or KVNamespace, R2Bucket, etc.
     };
   }
   ```
   `apps/api/config.check.ts` fails typecheck if `env.ts` and the config drift apart.

4. **Update tests** if they need the binding — `@cloudflare/vitest-plugin` loads
   `cloudflare.config.ts` and simulates most bindings locally

5. Run checks:
   ```bash
   pnpm run typecheck
   pnpm --filter @cf-ai-spa/api run test
   pnpm --dir apps/api exec cf deploy --dry-run --mode staging
   ```
