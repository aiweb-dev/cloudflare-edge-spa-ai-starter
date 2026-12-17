import { defineWranglerConfig } from "wrangler/experimental-config";

// Build and dev-server settings for `cf dev` / `cf build` / `cf deploy` (the Worker itself is
// configured in cloudflare.config.ts).
export default defineWranglerConfig({
  // The SPA build (apps/web). `cf dev` needs it to exist: run `pnpm local:setup` once.
  assetsDirectory: "../web/dist",
  // Env is hand-written in src/env.ts and checked against cloudflare.config.ts by config.check.ts.
  types: { generate: false },
  dev: {
    // The Vite dev server proxies /api to this port.
    port: 8788,
    // @feature:sandbox:begin
    // Containers need Docker, so they are off by default locally (tests never build them).
    // `pnpm run dev:containers` opts back in.
    enableContainers: false,
    // @feature:sandbox:end
  },
});
