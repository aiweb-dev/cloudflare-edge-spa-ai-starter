import type { Env, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";

export interface ApiSecurityOptions {
  // Chat-style requests carry the client's whole history; schemas cap individual fields.
  maxBodyBytes: number;
}

// Security stack for a JSON API: use as `app.use("/api/*", ...apiSecurity({ maxBodyBytes }))`.
export function apiSecurity({ maxBodyBytes }: ApiSecurityOptions): MiddlewareHandler[] {
  return [
    secureHeaders(),
    // Cookie-authenticated routes: reject cross-site form posts. JSON requests are
    // already protected, since cross-origin JSON needs a CORS preflight we never grant.
    csrf(),
    bodyLimit({
      maxSize: maxBodyBytes,
      onError: (c) => c.json({ error: "Request body too large" }, 413),
    }),
  ];
}

// JSON `notFound` and `onError` handlers, so API clients never get an HTML error page.
export function jsonErrors<E extends Env>(app: Hono<E>): void {
  app.notFound((c) => c.json({ error: "Not found" }, 404));

  app.onError((err, c) => {
    // Thrown by middleware/validators (e.g. malformed JSON → 400, CSRF → 403).
    if (err instanceof HTTPException) {
      return c.json({ error: err.message || "Request failed" }, err.status);
    }
    console.error(JSON.stringify({ event: "unhandled_error", path: c.req.path, err: String(err) }));
    return c.json({ error: "Internal server error" }, 500);
  });
}
