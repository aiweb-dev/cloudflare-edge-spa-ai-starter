import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig(async () => {
  // Test fixture only: the Better Auth tables are created by the app's migration, so the
  // tests run against exactly the schema the app deploys. Never imported by `src/`.
  const migrations = await readD1Migrations(resolve(__dirname, "../../apps/api/migrations"));

  return {
    plugins: [
      cloudflareTest({
        remoteBindings: false,
        miniflare: {
          compatibilityDate: "2026-09-27",
          compatibilityFlags: ["nodejs_compat"],
          d1Databases: ["DB"],
          bindings: { TEST_MIGRATIONS: migrations },
        },
      }),
    ],
    test: {
      include: ["src/**/__tests__/**/*.test.ts"],
      setupFiles: ["./src/__tests__/setup/apply-migrations.ts"],
    },
  };
});
