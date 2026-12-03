import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { type Auth, createAuth } from "../create-auth.js";
import { type SessionEnv, sessionMiddleware } from "../session-middleware.js";

const database = (env as unknown as { DB: D1Database }).DB;
const auth = createAuth({
  database,
  secret: "test-secret-at-least-32-characters-long",
  baseURL: "http://localhost",
});

const app = new Hono<SessionEnv>()
  .use("*", async (c, next) => {
    c.set("auth", auth as Auth);
    await next();
  })
  .use("/me", sessionMiddleware)
  .get("/me", (c) => c.json(c.var.user));

describe("sessionMiddleware", () => {
  it("answers 401 JSON when there is no session", async () => {
    const res = await app.request("/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("sets c.var.user from a valid session cookie", async () => {
    const email = `s-${crypto.randomUUID()}@example.com`;
    const signedUp = await auth.api.signUpEmail({
      body: { email, password: "correct-horse-battery", name: "T" },
      returnHeaders: true,
    });
    const cookie = signedUp.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");

    const res = await app.request("/me", { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: signedUp.response.user.id, email });
  });
});
