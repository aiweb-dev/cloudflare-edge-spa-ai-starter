import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { type CheckResult, exitCode, formatResults, runDoctor } from "./doctor.ts";
import { CF_CONFIG, EXAMPLE, fakeRunner, makeProject, removeProject } from "./test-utils.ts";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeProject));
});

const PACKAGE = JSON.stringify({ engines: { node: ">=24" }, packageManager: "pnpm@12.6.0" });
const GOOD_ENV = [
  "ENVIRONMENT=development",
  "AI_GATEWAY_ID=default",
  `BETTER_AUTH_SECRET=${"k".repeat(44)}`,
  "BETTER_AUTH_URL=http://localhost:5173",
].join("\n");

async function project(overrides: Record<string, string | null> = {}): Promise<string> {
  const files: Record<string, string> = {
    "package.json": PACKAGE,
    "apps/api/.dev.vars.example": EXAMPLE,
    "apps/api/.dev.vars": GOOD_ENV,
    "apps/api/cloudflare.config.ts": CF_CONFIG,
    "apps/api/node_modules/.bin/cf": "",
    "apps/web/dist/.keep": "",
  };
  for (const [name, content] of Object.entries(overrides)) {
    if (content === null) delete files[name];
    else files[name] = content;
  }
  const root = await makeProject(files);
  roots.push(root);
  return root;
}

const healthy = {
  "pnpm --version": { stdout: "12.6.0\n" },
  "pnpm exec cf d1 migrations list": { stdout: "[]\n" },
};

const find = (results: CheckResult[], name: RegExp): CheckResult => {
  const hit = results.find((r) => name.test(r.name));
  assert.ok(hit, `no check matching ${name}`);
  return hit;
};

test("a healthy project passes every required check", async () => {
  const root = await project();
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.equal(exitCode(results), 0);
  assert.equal(results.filter((r) => r.status === "fail").length, 0);
  assert.match(formatResults(results), /All required checks passed\./);
});

test("an unsupported Node fails with the version it needs", async () => {
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root: await project(), docker: false, account: false },
    { run, nodeVersion: "20.13.1" },
  );
  const node = find(results, /Node\.js/);
  assert.equal(node.status, "fail");
  assert.match(node.detail ?? "", /need >= 24/);
  assert.equal(exitCode(results), 1);
});

test("a placeholder auth secret fails and says how to fix it", async () => {
  const root = await project({
    "apps/api/.dev.vars": GOOD_ENV.replace(
      /BETTER_AUTH_SECRET=.*/,
      "BETTER_AUTH_SECRET=replace-with-a-random-32-byte-secret",
    ),
  });
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  const secret = find(results, /BETTER_AUTH_SECRET/);
  assert.equal(secret.status, "fail");
  assert.match(secret.fix ?? "", /openssl rand -base64 32/);
});

test("a missing .dev.vars points at local:setup", async () => {
  const root = await project({ "apps/api/.dev.vars": null });
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.equal(find(results, /\.dev\.vars/).fix, "pnpm local:setup");
});

test("missing keys are named", async () => {
  const root = await project({
    "apps/api/.dev.vars": `ENVIRONMENT=development\nBETTER_AUTH_SECRET=${"k".repeat(44)}`,
  });
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.match(find(results, /\.dev\.vars keys/).detail ?? "", /AI_GATEWAY_ID, BETTER_AUTH_URL/);
});

test("pending migrations fail the database check", async () => {
  const root = await project();
  const { run } = fakeRunner({
    ...healthy,
    "pnpm exec cf d1 migrations list": { stdout: '[{ "Name": "0001_better_auth.sql" }]\n' },
  });
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  const db = find(results, /Local database/);
  assert.equal(db.status, "fail");
  assert.equal(db.fix, "pnpm local:setup");
});

test("without installed dependencies the database check is skipped, not failed", async () => {
  const root = await project({ "apps/api/node_modules/.bin/cf": null });
  const { run, calls } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.equal(find(results, /Dependencies/).status, "fail");
  assert.equal(find(results, /Local database/).status, "skip");
  assert.ok(!calls.some((c) => c.includes("migrations list")));
});

test("Docker stopped is not a failure unless Docker was requested", async () => {
  const root = await project();
  const { run, calls } = fakeRunner({
    ...healthy,
    docker: { code: 1, stderr: "Cannot connect to the Docker daemon" },
  });

  const quiet = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.equal(find(quiet, /Docker/).status, "skip");
  assert.equal(exitCode(quiet), 0);
  assert.ok(!calls.some((c) => c.startsWith("docker")), "Docker is not even asked");

  const asked = await runDoctor(
    { root, docker: true, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.equal(find(asked, /Docker/).status, "fail");
  assert.equal(exitCode(asked), 1);
});

test("no Cloudflare login is never a problem by default, and only a warning when asked", async () => {
  const root = await project();
  const { run, calls } = fakeRunner({
    ...healthy,
    "pnpm exec cf auth whoami": {
      stdout: '{ "authenticated": false, "error": "Not logged in" }\n',
    },
  });

  const quiet = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.ok(!quiet.some((r) => /Cloudflare/.test(r.name)), "the login is not mentioned");
  assert.ok(!calls.some((c) => c.includes("whoami")), "cf auth whoami is never called");
  assert.equal(exitCode(quiet), 0);

  const asked = await runDoctor(
    { root, docker: false, account: true },
    { run, nodeVersion: "24.13.1" },
  );
  const login = find(asked, /Cloudflare/);
  assert.equal(login.status, "fail");
  assert.equal(login.required, false);
  assert.equal(exitCode(asked), 0, "an optional check never fails the run");
  assert.match(formatResults(asked), /warn {2}Cloudflare login/);
});

test("a missing pnpm is reported with how to install it", async () => {
  const root = await project();
  const { run } = fakeRunner({ ...healthy, "pnpm --version": { code: 127 } });
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  assert.match(find(results, /^pnpm$/).fix ?? "", /corepack/);
});

test("a missing assets directory fails, because cf dev will not start without it", async () => {
  const root = await project({ "apps/web/dist/.keep": null });
  const { run } = fakeRunner(healthy);
  const results = await runDoctor(
    { root, docker: false, account: false },
    { run, nodeVersion: "24.13.1" },
  );
  const assets = find(results, /apps\/web\/dist/);
  assert.equal(assets.status, "fail");
  assert.equal(exitCode(results), 1);
  assert.match(assets.fix ?? "", /pnpm local:setup/);
});
