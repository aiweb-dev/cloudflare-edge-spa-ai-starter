import type { Context, Env } from "hono";
import { createMiddleware } from "hono/factory";

// The part of Cloudflare's `RateLimit` binding this package uses. Declared here so the
// package needs no binding names (or the app's `Env`): the app passes the binding in.
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

// Returns the rate-limit key for a request, or null to skip limiting.
export type KeyFn<E extends Env = Env> = (c: Context<E>) => string | null;

// The client IP is always present behind Cloudflare's edge. It's absent only in
// local dev/tests without the header, where limiting is skipped.
export const byClientIp = <E extends Env>(c: Context<E>): string | null =>
  c.req.header("cf-connecting-ip") ?? null;

// Keys by the authenticated user, so it must run after the middleware that sets `user`
// (an unauthenticated request has no key and is not limited here).
export const byUserId = <E extends Env>(c: Context<E>): string | null =>
  (c.var as { user?: { id: string } }).user?.id ?? null;

export interface RateLimitOptions<E extends Env> {
  // Picks the binding from the app's environment, e.g. `(c) => c.env.AI_RATE_LIMITER`.
  limiter: (c: Context<E>) => RateLimiter;
  key: KeyFn<E>;
}

export function rateLimit<E extends Env>({ limiter, key }: RateLimitOptions<E>) {
  return createMiddleware<E>(async (c, next) => {
    const k = key(c);
    if (k) {
      const { success } = await limiter(c).limit({ key: k });
      if (!success) {
        return c.json({ error: "Too many requests" }, 429, { "Retry-After": "60" });
      }
    }
    await next();
  });
}
