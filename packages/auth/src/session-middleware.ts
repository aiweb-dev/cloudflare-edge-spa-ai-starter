import { createMiddleware } from "hono/factory";
import type { Auth } from "./create-auth.js";

// The part of an app's Hono environment this package reads and writes. The app's own `Env`
// is assignable to it, so the package never has to import it.
export interface SessionEnv {
  Variables: {
    auth: Auth;
    user: { email: string; id: string };
  };
}

// Requires a valid Better Auth session (cookie set by the Better Auth handler) and exposes
// the user as `c.var.user`. Run it after the middleware that sets `c.var.auth`.
export const sessionMiddleware = createMiddleware<SessionEnv>(async (c, next) => {
  const session = await c.var.auth.api.getSession({ headers: c.req.raw.headers });

  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("user", { id: session.user.id, email: session.user.email });

  await next();
});
