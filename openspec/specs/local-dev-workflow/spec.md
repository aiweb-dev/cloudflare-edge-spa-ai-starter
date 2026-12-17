# local-dev-workflow Specification

## Purpose

Defines everyday local development behaviour beyond first-run setup: which services are real versus simulated, how to reset and seed local state, how dev processes start and stop, and how developers and coding agents inspect and debug a running local Worker.

## Requirements

### Requirement: Workers AI is explicitly remote
The Workers AI binding in `apps/api/cloudflare.config.ts`, shared by every mode (production, staging and previews), SHALL be declared remote for local dev (`dev: { remote: true }`), so local chat visibly uses real Workers AI. Tests SHALL NOT open a remote connection.

#### Scenario: Dev server start
- **WHEN** the local dev server starts with a Cloudflare login present
- **THEN** it reports no warning about the AI binding's remote setting

#### Scenario: Tests need no login
- **WHEN** the test suite runs on a machine with no Cloudflare login or API token
- **THEN** it passes and makes no request to Cloudflare

### Requirement: Remote AI cost is documented
The project documentation SHALL state that local chat and agent tasks call real Workers AI through the AI Gateway, require a Cloudflare login, and are billed to the account.

#### Scenario: New developer reads the dev section
- **WHEN** a developer reads the local development documentation
- **THEN** it says Workers AI is not simulated locally and names the login step

### Requirement: Reset local state
The reset command SHALL delete the local binding state directory and then run first-run setup, so the database is migrated again. It SHALL NOT modify the local environment file and SHALL NOT call Cloudflare. A dry-run option SHALL list what would be removed without removing it.

#### Scenario: Reset after experiments
- **WHEN** reset runs in a project with local data
- **THEN** previous local users, conversations and objects are gone and the schema is applied again

#### Scenario: Environment file preserved
- **WHEN** reset runs
- **THEN** the local environment file is byte-for-byte unchanged

#### Scenario: Dry run
- **WHEN** reset runs with the dry-run option
- **THEN** nothing is deleted and the paths that would be removed are printed

### Requirement: Seed a development user
The seed command SHALL create one well-known development user by calling the running dev server's real email sign-up endpoint, so authentication, password hashing and hooks behave exactly as in normal sign-up. It SHALL be repeatable: when the user already exists it SHALL report that and succeed.

#### Scenario: First seed
- **WHEN** seed runs against a running dev server with an empty database
- **THEN** the development user can sign in with the printed credentials

#### Scenario: Second seed
- **WHEN** seed runs again
- **THEN** it reports the user already exists and exits successfully

#### Scenario: Server not running
- **WHEN** seed runs and nothing answers at the configured origin
- **THEN** it exits non-zero and says to start `pnpm dev` first

### Requirement: Seed refuses non-local targets
The seed command SHALL only target a loopback origin and SHALL exit non-zero without sending any request when the configured origin is anything else.

#### Scenario: Remote origin configured
- **WHEN** the configured origin is a non-loopback host
- **THEN** seed exits non-zero, sends no request, and names the origin it refused

### Requirement: Dev processes stop together
Starting local development SHALL run the web and API dev servers together, and when either exits with a failure SHALL stop the other and exit non-zero.

#### Scenario: API server fails to start
- **WHEN** the API dev server exits with an error during `pnpm dev`
- **THEN** the web dev server is stopped and the command exits non-zero

### Requirement: Local data inspection is documented
The documentation SHALL describe how to view and edit local D1, KV, R2, Durable Object and Workflow data in the dev server's local inspection UI, and how to point a coding agent at its machine-readable API.

#### Scenario: Developer wants to see local rows
- **WHEN** a developer looks up how to inspect the local database
- **THEN** the documentation gives the URL (port and path) of the inspection UI and notes that terminal hotkeys are unavailable when the dev servers run together

### Requirement: Shared debugger configuration
The repository SHALL include an editor configuration that attaches a debugger to the local Worker's inspector, and version control SHALL track that file while continuing to ignore other editor settings.

#### Scenario: Breakpoint in a route handler
- **WHEN** a developer starts the dev server, attaches with the shared configuration and sets a breakpoint in an API route
- **THEN** a request to that route pauses at the breakpoint

#### Scenario: Other editor files stay ignored
- **WHEN** a developer has personal files under `.vscode/`
- **THEN** version control does not list them as untracked
