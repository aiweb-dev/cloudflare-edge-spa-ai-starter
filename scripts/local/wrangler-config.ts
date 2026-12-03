/** The static assets directory the Worker serves, as written in wrangler.jsonc. */
export function assetsDirectory(wranglerConfig: string | undefined): string {
  const match = wranglerConfig?.match(/"assets"\s*:\s*\{[\s\S]*?"directory"\s*:\s*"([^"]+)"/);
  return match?.[1] ?? "apps/web/dist";
}
