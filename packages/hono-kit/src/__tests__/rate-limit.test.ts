import { type Env, Hono } from "hono";
import { describe, expect, it } from "vitest";
import { byClientIp, byUserId, type KeyFn, type RateLimiter, rateLimit } from "../rate-limit.js";

interface TestEnv extends Env {
  Bindings: { LIMITER: RateLimiter };
  Variables: { user?: { id: string } };
}

// Allows `allowed` calls per key, then refuses, recording every key it was asked about.
function fakeLimiter(allowed: number) {
  const counts = new Map<string, number>();
  const limiter: RateLimiter = {
    async limit({ key }) {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { success: n <= allowed };
    },
  };
  return { limiter, counts };
}

function appWith(key: KeyFn<TestEnv>, user?: { id: string }): Hono<TestEnv> {
  const app = new Hono<TestEnv>();
  app.use("*", async (c, next) => {
    if (user) c.set("user", user);
    await next();
  });
  app.use("*", rateLimit<TestEnv>({ limiter: (c) => c.env.LIMITER, key }));
  app.get("/", (c) => c.text("ok"));
  return app;
}

const request = (app: Hono<TestEnv>, limiter: RateLimiter, headers?: Record<string, string>) =>
  app.request("/", headers ? { headers } : {}, { LIMITER: limiter });

describe("rateLimit", () => {
  it("passes requests through while the limiter allows them", async () => {
    const { limiter } = fakeLimiter(2);
    const app = appWith(byClientIp);
    const headers = { "cf-connecting-ip": "198.51.100.1" };
    expect((await request(app, limiter, headers)).status).toBe(200);
    expect((await request(app, limiter, headers)).status).toBe(200);
  });

  it("answers 429 with Retry-After once the limiter refuses", async () => {
    const { limiter } = fakeLimiter(1);
    const app = appWith(byClientIp);
    const headers = { "cf-connecting-ip": "198.51.100.1" };
    await request(app, limiter, headers);
    const res = await request(app, limiter, headers);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await res.json()).toEqual({ error: "Too many requests" });
  });

  it("limits each key separately", async () => {
    const { limiter } = fakeLimiter(1);
    const app = appWith(byClientIp);
    await request(app, limiter, { "cf-connecting-ip": "198.51.100.1" });
    const other = await request(app, limiter, { "cf-connecting-ip": "203.0.113.7" });
    expect(other.status).toBe(200);
  });

  it("skips limiting when the key is null", async () => {
    const { limiter, counts } = fakeLimiter(0);
    const app = appWith(byClientIp);
    const res = await request(app, limiter);
    expect(res.status).toBe(200);
    expect(counts.size).toBe(0);
  });

  it("byUserId keys by the authenticated user and skips anonymous requests", async () => {
    const { limiter, counts } = fakeLimiter(5);
    await request(appWith(byUserId, { id: "user-1" }), limiter);
    expect([...counts.keys()]).toEqual(["user-1"]);
    const anonymous = await request(appWith(byUserId), limiter);
    expect(anonymous.status).toBe(200);
    expect(counts.size).toBe(1);
  });
});
