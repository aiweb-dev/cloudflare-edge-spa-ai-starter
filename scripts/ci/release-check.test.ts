import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRelease } from "./release-check.ts";

test("a tag equal to v plus the package version is a release", () => {
  assert.deepEqual(checkRelease("v1.2.3", "1.2.3"), []);
});

test("a tag that differs from the package version is refused, saying how to fix it", () => {
  const [problem] = checkRelease("v1.2.4", "1.2.3");
  assert.match(problem?.message ?? "", /does not match the package version 1\.2\.3/);
  assert.match(
    problem?.message ?? "",
    /Bump packages\/create-cf-edge-spa\/package\.json to 1\.2\.4/,
  );
});

test("malformed tags and pre-release versions are refused", () => {
  assert.match(checkRelease("1.2.3", "1.2.3")[0]?.message ?? "", /must look like v1\.2\.3/);
  assert.match(
    checkRelease("v1.2.3-rc.1", "1.2.3-rc.1")[0]?.message ?? "",
    /must look like v1\.2\.3/,
  );
});

test("the development placeholder version can never be released", () => {
  assert.match(checkRelease("v0.0.0", "0.0.0")[0]?.message ?? "", /development placeholder/);
});
