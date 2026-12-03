import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { type AuthEmail, type CreateAuthOptions, createAuth, parseList } from "../create-auth.js";

const database = (env as unknown as { DB: D1Database }).DB;

const options = (extra: Partial<CreateAuthOptions> = {}): CreateAuthOptions => ({
  database,
  secret: "test-secret-at-least-32-characters-long",
  baseURL: "http://localhost",
  ...extra,
});

const signUp = (auth: ReturnType<typeof createAuth>, email: string) =>
  auth.api.signUpEmail({ body: { email, password: "correct-horse-battery", name: "T" } });

const unique = (domain: string) => `u-${crypto.randomUUID()}@${domain}`;

describe("sign-up policy", () => {
  it("allows any sign-up when no policy is given", async () => {
    const result = await signUp(createAuth(options()), unique("anywhere.dev"));
    expect(result.user.email).toContain("@anywhere.dev");
  });

  it("allows sign-up when the policy accepts the email", async () => {
    const auth = createAuth(options({ signUpAllowed: (email) => email.endsWith("@allowed.com") }));
    const result = await signUp(auth, unique("allowed.com"));
    expect(result.user.email).toContain("@allowed.com");
  });

  it("rejects sign-up when the policy refuses the email, creating no user", async () => {
    const auth = createAuth(options({ signUpAllowed: (email) => email.endsWith("@allowed.com") }));
    const email = unique("blocked.com");
    await expect(signUp(auth, email)).rejects.toThrow(/restricted/);
    const row = await database.prepare("SELECT id FROM user WHERE email = ?").bind(email).first();
    expect(row).toBeNull();
  });
});

describe("email verification", () => {
  const email: AuthEmail = {
    sendResetPassword: vi.fn(async () => {}),
    sendVerificationEmail: vi.fn(async () => {}),
  };

  it("is not required without email callbacks", () => {
    const auth = createAuth(options());
    expect(auth.options.emailAndPassword?.requireEmailVerification).toBe(false);
    expect(auth.options.emailAndPassword).not.toHaveProperty("sendResetPassword");
    expect(auth.options.emailVerification).toBeUndefined();
  });

  it("is required, and mail is sent on sign-up, when email callbacks are given", async () => {
    const auth = createAuth(options({ email }));
    expect(auth.options.emailAndPassword?.requireEmailVerification).toBe(true);
    expect(auth.options.emailAndPassword?.sendResetPassword).toBe(email.sendResetPassword);

    await signUp(auth, unique("mail.dev"));
    expect(email.sendVerificationEmail).toHaveBeenCalledOnce();
  });
});

describe("configuration passed to Better Auth", () => {
  it("uses a fixed base URL by default", () => {
    expect(createAuth(options()).options.baseURL).toBe("http://localhost");
  });

  it("derives the base URL from allowed hosts, falling back to the fixed one", () => {
    const auth = createAuth(options({ allowedHosts: ["*.example.dev"] }));
    expect(auth.options.baseURL).toEqual({
      allowedHosts: ["*.example.dev"],
      protocol: "auto",
      fallback: "http://localhost",
    });
  });

  it("disables Better Auth's in-memory limiter and trusts cf-connecting-ip", () => {
    const auth = createAuth(options());
    expect(auth.options.rateLimit?.enabled).toBe(false);
    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual(["cf-connecting-ip"]);
  });

  it("hands social providers to Better Auth", () => {
    const github = { clientId: "id", clientSecret: "secret" };
    const auth = createAuth(options({ socialProviders: { github } }));
    expect(auth.options.socialProviders?.github).toEqual(github);
  });
});

describe("parseList", () => {
  it("splits, trims and drops empty items", () => {
    expect(parseList(" a.com , ,b.io,")).toEqual(["a.com", "b.io"]);
  });

  it("returns an empty list for unset or empty values", () => {
    expect(parseList(undefined)).toEqual([]);
    expect(parseList("")).toEqual([]);
  });
});
