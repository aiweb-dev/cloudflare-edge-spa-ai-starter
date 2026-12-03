// Facts about the template repository that the customize scripts rely on.
export const TEMPLATE = {
  // The literal every derived name (workers, packages, buckets, gateways) contains.
  name: "cf-ai-spa",
  // owner/repo of the template on GitHub, lowercase. Used to refuse running in place on it.
  repo: "aiweb-dev/cloudflare-edge-spa-ai-starter",
} as const;
