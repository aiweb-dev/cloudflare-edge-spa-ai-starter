import { waitUntil } from "cloudflare:workers";
import { createAuth as createBetterAuth, parseList } from "@cf-ai-spa/auth";
import type { Env } from "../env.js";
import { isEmailConfigured, linkEmail, sendAuthEmail } from "./email.js";

type Bindings = Env["Bindings"];

export type SocialProviderId = "github" | "google";

// Only enable a social provider when both its credentials are configured, so
// local dev and tests work with email/password alone.
interface SocialCredentials {
  clientId: string | undefined;
  clientSecret: string | undefined;
}

type ReadCredentials = (env: Bindings) => SocialCredentials;

// One entry per provider: where its credentials live in the environment.
const socialCredentials: Partial<Record<SocialProviderId, ReadCredentials>> = {
  // @feature:social-login:begin
  github: (env) => ({ clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }),
  google: (env) => ({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }),
  // @feature:social-login:end
};

function socialProviders(env: Bindings) {
  const enabled: Partial<Record<SocialProviderId, { clientId: string; clientSecret: string }>> = {};
  for (const [id, read] of Object.entries(socialCredentials) as [
    SocialProviderId,
    ReadCredentials,
  ][]) {
    const { clientId, clientSecret } = read(env);
    if (clientId && clientSecret) enabled[id] = { clientId, clientSecret };
  }
  return enabled;
}

export function enabledSocialProviders(env: Bindings): SocialProviderId[] {
  return Object.keys(socialProviders(env)) as SocialProviderId[];
}

// AUTH_ALLOWED_EMAIL_DOMAINS: comma-separated list (e.g. "example.com,acme.io").
// Empty/unset = open sign-up. Applies to email/password AND social sign-ups,
// because both create users through the same database hook.
export function isEmailAllowed(env: Bindings, email: string): boolean {
  const domains = parseList(env.AUTH_ALLOWED_EMAIL_DOMAINS).map((d) => d.toLowerCase());
  if (domains.length === 0) return true;
  const domain = email.split("@").pop()?.toLowerCase() ?? "";
  return domains.includes(domain);
}

// Wires the reusable Better Auth factory (@cf-ai-spa/auth) to this app's bindings, sign-up
// policy, email sender and social credentials. Bindings are per-request on Workers, so the
// instance is created per request (cached on the Hono context by the middleware in index.ts).
// PR previews each get their own hostname: BETTER_AUTH_ALLOWED_HOSTS switches the factory to a
// per-request base URL restricted to those hosts.
export function createAuth(env: Bindings) {
  // @feature:email:begin
  const emailEnabled = isEmailConfigured(env);
  // @feature:email:end

  return createBetterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    allowedHosts: parseList(env.BETTER_AUTH_ALLOWED_HOSTS),
    signUpAllowed: (email) => isEmailAllowed(env, email),
    // @feature:email:begin
    ...(emailEnabled && {
      email: {
        // Not awaited (waitUntil) so response timing doesn't reveal whether the account exists.
        sendResetPassword: async ({ user, url }) => {
          waitUntil(
            sendAuthEmail(env, {
              to: user.email,
              subject: "Reset your password",
              ...linkEmail("Reset your password", url),
            }),
          );
        },
        sendVerificationEmail: async ({ user, url }) => {
          waitUntil(
            sendAuthEmail(env, {
              to: user.email,
              subject: "Verify your email",
              ...linkEmail("Verify your email address", url),
            }),
          );
        },
      },
    }),
    // @feature:email:end
    socialProviders: socialProviders(env),
  });
}
