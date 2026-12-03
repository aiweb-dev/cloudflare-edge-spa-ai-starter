import { Hono } from "hono";
import type { Env } from "../env.js";
import { enabledSocialProviders } from "../lib/auth.js";
import { isEmailConfigured } from "../lib/email.js";

// Public, non-secret auth capabilities so the SPA only renders what works.
export const authConfigRoutes = new Hono<Env>().get("/providers", (c) => {
  const capabilities = {
    socialProviders: enabledSocialProviders(c.env),
    emailVerification: false,
    passwordReset: false,
  };
  // @feature:email:begin
  capabilities.emailVerification = isEmailConfigured(c.env);
  capabilities.passwordReset = isEmailConfigured(c.env);
  // @feature:email:end
  return c.json(capabilities);
});
