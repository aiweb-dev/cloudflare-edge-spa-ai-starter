#!/usr/bin/env bash
# Scaffolds the template with the given features into <out>, then runs the project's own checks.
# CI runs this once per matrix cell; run it locally to reproduce a failing cell:
#
#   scripts/ci/scaffold-check.sh "agent-tasks,email,social-login" /tmp/scaffold-no-sandbox
#
# Features are the ones to KEEP: a comma list, `all` or `none`.
set -euo pipefail

features="${1:?usage: scaffold-check.sh <features> <out-dir>}"
out="${2:?usage: scaffold-check.sh <features> <out-dir>}"
here="$(cd "$(dirname "$0")" && pwd)"

echo "::group::Scaffold (keep: ${features})"
node "$here/scaffold.ts" --features "$features" --out "$out"
echo "::endgroup::"

cd "$out"

echo "::group::Template name must be gone"
node "$here/scaffold.ts" --check-name --out "$out"
echo "::endgroup::"

echo "::group::Install"
# The rename changed the workspace package names, so the lockfile is regenerated here.
pnpm install --no-frozen-lockfile
echo "::endgroup::"

echo "::group::Tidy formatting of edited files"
# Removing a feature can leave a file Biome would format differently (a collapsed list, for example).
pnpm run lint:fix
echo "::endgroup::"

echo "::group::Lint"
pnpm run lint
echo "::endgroup::"

echo "::group::Typecheck"
pnpm run typecheck
echo "::endgroup::"

echo "::group::Test"
# apps/api's first test file starts several Workers at once. On a cold or busy machine a few
# tests time out (5 s default) although they pass alone, also on an unmodified checkout. One retry
# turns that into a pass, and a real failure still fails twice.
pnpm run test || { echo "Retrying once: tests can time out while Workers start cold"; pnpm run test; }
echo "::endgroup::"

echo "::group::Build"
pnpm run build
echo "::endgroup::"

echo "::group::Validate the Worker bundle (production + staging)"
pnpm --dir apps/api exec cf deploy --dry-run
pnpm --dir apps/api exec cf deploy --dry-run --mode staging
echo "::endgroup::"
