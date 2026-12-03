import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiSecurity, jsonErrors } from "../api-security.js";

function buildApp() {
  const app = new Hono();
  app.use("/api/*", ...apiSecurity({ maxBodyBytes: 100 }));
  app.get("/api/ok", (c) => c.json({ ok: true }));
  app.post("/api/echo", async (c) => c.json({ length: (await c.req.text()).length }));
  app.get("/api/teapot", () => {
    throw new HTTPException(418, { message: "I'm a teapot" });
  });
  app.get("/api/silent", () => {
    throw new HTTPException(400);
  });
  app.get("/api/boom", () => {
    throw new Error("secret detail");
  });
  jsonErrors(app);
  return app;
}

afterEach(() => vi.restoreAllMocks());

describe("apiSecurity", () => {
  it("sets security headers", async () => {
    const res = await buildApp().request("/api/ok");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
  });

  it("rejects bodies over the limit with a JSON 413", async () => {
    const res = await buildApp().request("/api/echo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "x".repeat(101),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Request body too large" });
  });

  it("accepts bodies within the limit", async () => {
    const res = await buildApp().request("/api/echo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "x".repeat(100),
    });
    expect(res.status).toBe(200);
  });

  it("rejects cross-site form posts (CSRF)", async () => {
    const res = await buildApp().request("http://localhost/api/echo", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.example",
      },
      body: "a=b",
    });
    expect(res.status).toBe(403);
  });
});

describe("jsonErrors", () => {
  it("answers unknown routes with a JSON 404", async () => {
    const res = await buildApp().request("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("maps HTTPException to its status and message", async () => {
    const res = await buildApp().request("/api/teapot");
    expect(res.status).toBe(418);
    expect(await res.json()).toEqual({ error: "I'm a teapot" });
  });

  it("falls back to a generic message for an HTTPException without one", async () => {
    const res = await buildApp().request("/api/silent");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Request failed" });
  });

  it("hides unexpected errors behind a 500 and logs them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await buildApp().request("/api/boom");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
    expect(String(log.mock.calls[0]?.[0])).toContain("unhandled_error");
  });
});
