import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signUpAndGetCookie } from "./setup/session.js";

describe("/api/sandbox/exec", () => {
  it("requires a session", async () => {
    const res = await SELF.fetch("http://localhost/api/sandbox/exec", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "console.log(1)" }),
    });
    expect(res.status).toBe(401);
  });

  it("validates the request body", async () => {
    const cookie = await signUpAndGetCookie();
    const res = await SELF.fetch("http://localhost/api/sandbox/exec", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ code: "" }),
    });
    expect(res.status).toBe(400);
  });
});
