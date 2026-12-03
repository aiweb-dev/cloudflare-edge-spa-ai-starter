#!/usr/bin/env node
// The Node version is checked before anything else loads, so that an old Node prints a clear
// message instead of a syntax error from a module it cannot parse. This file therefore uses only
// features available on every Node version that can run ES modules with top-level await.
const REQUIRED_MAJOR = 24;
const major = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
if (major < REQUIRED_MAJOR) {
  console.error(
    `create-cf-edge-spa needs Node.js ${REQUIRED_MAJOR} or later (this is ${process.versions.node}).\n` +
      "Install the current LTS release from https://nodejs.org, or use a version manager (nvm, fnm, Volta).",
  );
  process.exit(1);
}

const { main } = await import("./main.js");
process.exitCode = await main(process.argv.slice(2));
