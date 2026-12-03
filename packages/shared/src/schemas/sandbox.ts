import { z } from "zod";

export const SandboxExecRequestSchema = z.object({
  // JavaScript source, run with `node -e` in an isolated container
  code: z.string().min(1).max(20_000),
});
