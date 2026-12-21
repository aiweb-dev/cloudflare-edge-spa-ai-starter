import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Optional extra hostnames for the dev server (a tunnel or custom domain), comma-separated.
  // Set DEV_ALLOWED_HOSTS in apps/web/.env or the shell; see apps/web/.env.example.
  const env = loadEnv(mode, process.cwd(), "");
  const allowedHosts = (env.DEV_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);

  return {
    plugins: [
      devtools(),
      tailwindcss(),
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
    ],
    server: {
      allowedHosts,
      proxy: {
        "/api": {
          target: "http://localhost:8788",
          changeOrigin: true,
        },
      },
    },
  };
});
