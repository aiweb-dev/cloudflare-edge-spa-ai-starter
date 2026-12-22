import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { gatewayId, missingEnv } from "../check-env.ts";

describe("check-env", () => {
  it("lists missing credentials", () => {
    expect(missingEnv({})).toEqual(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
    expect(missingEnv({ CLOUDFLARE_ACCOUNT_ID: "a" })).toEqual(["CLOUDFLARE_API_TOKEN"]);
    expect(missingEnv({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" })).toEqual([]);
  });

  it("defaults the gateway to `default`", () => {
    expect(gatewayId({})).toBe("default");
    expect(gatewayId({ AI_GATEWAY_ID: "cf-ai-spa-staging" })).toBe("cf-ai-spa-staging");
  });

  it("exits non-zero naming the missing variable and the env file", () => {
    const script = fileURLToPath(new URL("../check-env.ts", import.meta.url));
    const result = spawnSync(process.execPath, [script], {
      env: { PATH: process.env.PATH ?? "", CLOUDFLARE_ACCOUNT_ID: "a" },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("CLOUDFLARE_API_TOKEN");
    expect(result.stderr).toContain("apps/evals/.env");
  });
});
