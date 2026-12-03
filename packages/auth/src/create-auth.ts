import { type BetterAuthOptions, betterAuth } from "better-auth";
import { APIError } from "better-auth/api";

export interface AuthEmailMessage {
  user: { email: string };
  url: string;
}

// Supplying `email` turns on email verification and password reset. The app decides how mail
// is sent (and should not await it, so response timing doesn't reveal whether an account exists).
export interface AuthEmail {
  sendResetPassword(message: AuthEmailMessage): Promise<void>;
  sendVerificationEmail(message: AuthEmailMessage): Promise<void>;
}

export type SocialProviders = NonNullable<BetterAuthOptions["socialProviders"]>;

export interface CreateAuthOptions {
  // A D1 database binding (or any database Better Auth supports). Typed through Better Auth,
  // so this package's public types need no Workers globals (the SPA typechecks them too).
  database: NonNullable<BetterAuthOptions["database"]>;
  secret: string;
  // Public origin of the app (it must match the browser's `Origin` for Better Auth's CSRF check).
  baseURL: string;
  // PR previews each get their own hostname, so a fixed `baseURL` would fail the origin check
  // there. When non-empty (wildcards allowed), the base URL is derived per request from these
  // hosts, which are also trusted as origins. Unknown hosts fall back to `baseURL`.
  allowedHosts?: string[];
  // Sign-up policy, applied to email/password AND social sign-ups (one database hook).
  signUpAllowed?: (email: string) => boolean;
  email?: AuthEmail;
  // Only the providers to enable, each with both credentials.
  socialProviders?: SocialProviders;
}

// Better Auth's limiter defaults to in-memory storage, which on Workers is per isolate and so
// ineffective, so it is disabled: limit credential and email endpoints with a Workers
// rate-limit binding instead (see `rateLimit` in @cf-ai-spa/hono-kit).
//
// Bindings are per-request on Workers, so create the instance per request rather than at
// module scope.
export function createAuth({
  database,
  secret,
  baseURL,
  allowedHosts = [],
  signUpAllowed,
  email,
  socialProviders = {},
}: CreateAuthOptions) {
  return betterAuth({
    database,
    secret,
    baseURL:
      allowedHosts.length === 0
        ? baseURL
        : { allowedHosts, protocol: "auto" as const, fallback: baseURL },
    basePath: "/api/auth",
    emailAndPassword: {
      enabled: true,
      // Verification is only enforceable when we can actually send email.
      requireEmailVerification: email !== undefined,
      ...(email && { sendResetPassword: email.sendResetPassword }),
    },
    ...(email && {
      emailVerification: {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: email.sendVerificationEmail,
      },
    }),
    socialProviders,
    rateLimit: { enabled: false },
    advanced: {
      // Behind Cloudflare this is the real client IP; X-Forwarded-For is client-controlled.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (signUpAllowed && !signUpAllowed(user.email)) {
              throw new APIError("FORBIDDEN", {
                message: "Sign-up is restricted for this email domain",
              });
            }
            return { data: user };
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

// Parses a comma-separated variable (e.g. "example.com, acme.io") into trimmed, non-empty items.
export function parseList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
