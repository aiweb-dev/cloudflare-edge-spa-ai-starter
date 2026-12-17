import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { DEV_USER, seed } from "./seed.ts";
import { makeProject, removeProject } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeProject));
});

async function project(url: string | undefined): Promise<string> {
  const files: Record<string, string> =
    url === undefined ? {} : { "apps/api/.dev.vars": `BETTER_AUTH_URL=${url}\n` };
  const root = await makeProject(files);
  roots.push(root);
  return root;
}

interface Sent {
  url: string;
  init: RequestInit | undefined;
}

function fakeFetch(respond: () => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    sent.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { impl, sent };
}

function run(root: string, respond: () => Response | Promise<Response>) {
  const { impl, sent } = fakeFetch(respond);
  const said: string[] = [];
  const result = seed({ root }, { fetch: impl, say: (t) => said.push(t) });
  return { result, sent, said };
}

test("first seed signs the dev user up through the real endpoint with an Origin header", async () => {
  const root = await project("http://localhost:5173");
  const { result, sent, said } = run(root, () => new Response("{}", { status: 200 }));
  assert.equal(await result, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.url, "http://localhost:5173/api/auth/sign-up/email");
  const headers = sent[0]?.init?.headers as Record<string, string>;
  assert.equal(headers.origin, "http://localhost:5173");
  assert.equal(JSON.parse(String(sent[0]?.init?.body)).email, DEV_USER.email);
  assert.ok(said.join("\n").includes(DEV_USER.password));
});

test("a second seed reports the user exists and succeeds", async () => {
  const root = await project("http://localhost:5173");
  const body = JSON.stringify({
    message: "User already exists. Use another email.",
    code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  });
  const { result, said } = run(root, () => new Response(body, { status: 422 }));
  assert.equal(await result, 0);
  assert.ok(said.some((s) => s.includes("already exists")));
});

test("an unreachable server exits non-zero and says to start pnpm dev", async () => {
  const root = await project("http://localhost:5173");
  const { result, said } = run(root, () => {
    throw new TypeError("fetch failed");
  });
  assert.equal(await result, 1);
  assert.ok(said.some((s) => s.includes("pnpm dev")));
});

test("a non-loopback origin is refused before any request is sent", async () => {
  const root = await project("https://my-app.example.workers.dev");
  const { result, sent, said } = run(root, () => new Response("{}"));
  assert.equal(await result, 1);
  assert.deepEqual(sent, []);
  assert.ok(said.some((s) => s.includes("https://my-app.example.workers.dev")));
});

test("loopback IP origins are allowed", async () => {
  for (const origin of ["http://127.0.0.1:5173", "http://[::1]:5173"]) {
    const root = await project(origin);
    const { result, sent } = run(root, () => new Response("{}"));
    assert.equal(await result, 0, origin);
    assert.equal(sent.length, 1);
  }
});

test("a lookalike host is not treated as loopback", async () => {
  const root = await project("http://localhost.evil.example");
  const { result, sent } = run(root, () => new Response("{}"));
  assert.equal(await result, 1);
  assert.deepEqual(sent, []);
});

test("a missing .dev.vars points at local:setup", async () => {
  const root = await project(undefined);
  const { result, sent, said } = run(root, () => new Response("{}"));
  assert.equal(await result, 1);
  assert.deepEqual(sent, []);
  assert.ok(said.some((s) => s.includes("local:setup")));
});

test("an unexpected server error is reported with its status", async () => {
  const root = await project("http://localhost:5173");
  const { result, said } = run(root, () => new Response("bad gateway", { status: 502 }));
  assert.equal(await result, 1);
  assert.ok(said.some((s) => s.includes("502")));
});
