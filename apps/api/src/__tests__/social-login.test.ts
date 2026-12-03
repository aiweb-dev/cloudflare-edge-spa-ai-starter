import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Env } from "../env.js";
import { createAuth, enabledSocialProviders } from "../lib/auth.js";

const baseEnv = env as unknown as Env["Bindings"];

describe("social login providers", () => {
  it("are off when no credentials are set", () => {
    expect(enabledSocialProviders(baseEnv)).toEqual([]);
  });

  it("turn on only when both the client ID and the client secret are set", () => {
    expect(enabledSocialProviders({ ...baseEnv, GITHUB_CLIENT_ID: "id" })).toEqual([]);
    expect(enabledSocialProviders({ ...baseEnv, GITHUB_CLIENT_SECRET: "secret" })).toEqual([]);
    expect(
      enabledSocialProviders({
        ...baseEnv,
        GITHUB_CLIENT_ID: "id",
        GITHUB_CLIENT_SECRET: "secret",
      }),
    ).toEqual(["github"]);
  });

  it("turn on independently of each other", () => {
    const google = { ...baseEnv, GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret" };
    expect(enabledSocialProviders(google)).toEqual(["google"]);
    expect(
      enabledSocialProviders({ ...google, GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" }),
    ).toEqual(["github", "google"]);
  });

  it("hand the credentials to Better Auth", () => {
    const auth = createAuth({
      ...baseEnv,
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
    });
    expect(auth.options.socialProviders?.github).toEqual({
      clientId: "gh-id",
      clientSecret: "gh-secret",
    });
    expect(auth.options.socialProviders?.google).toBeUndefined();
  });
});
