import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validate } from "../validate.js";

const app = new Hono().post("/echo", validate("json", z.object({ name: z.string().min(1) })), (c) =>
  c.json(c.req.valid("json")),
);

const post = (body: unknown) =>
  app.request("/echo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("validate", () => {
  it("passes valid input through, typed", async () => {
    const res = await post({ name: "Ada" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "Ada" });
  });

  it("answers 400 with { error: { formErrors, fieldErrors } }", async () => {
    const res = await post({ name: "" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { formErrors: string[]; fieldErrors: Record<string, string[]> };
    };
    expect(body.error.formErrors).toEqual([]);
    expect(body.error.fieldErrors.name).toHaveLength(1);
  });
});
