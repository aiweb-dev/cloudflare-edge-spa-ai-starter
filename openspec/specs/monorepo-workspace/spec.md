# monorepo-workspace Specification

## Purpose

Defines the pnpm monorepo workspace layout, package boundaries, and cross-package dependency rules that enforce runtime safety across browser, Workers, and universal code.

## Requirements

### Requirement: Workspace package structure
The workspace SHALL contain two applications, `apps/web` (browser SPA) and `apps/api` (Workers backend), plus workspace packages under `packages/`: shared UI components, cross-runtime types and schemas, shared TypeScript configurations, and reusable feature packages. Every workspace package SHALL be resolved by pnpm and importable from its siblings through the workspace protocol.

#### Scenario: All packages are recognized by pnpm
- **WHEN** `pnpm install` is run from the monorepo root
- **THEN** every package under `apps/` and `packages/` is resolved and its dependencies installed without errors

#### Scenario: Packages can import from workspace siblings
- **WHEN** `apps/web` declares a dependency on `packages/ui` using the workspace protocol
- **THEN** imports from `@cf-ai-spa/ui` resolve correctly at build time

#### Scenario: Server feature packages can be imported by the Worker
- **WHEN** `apps/api` declares a workspace dependency on a server feature package
- **THEN** its exports resolve when the Worker is typechecked, tested and bundled, without a separate build step for that package

### Requirement: Runtime type isolation
The workspace SHALL provide TypeScript configurations that prevent cross-runtime API usage: browser-only APIs (DOM) MUST NOT be available in `apps/api` or `packages/shared`, and Workers-only APIs MUST NOT be available in `packages/shared`.

#### Scenario: DOM API used in Worker code
- **WHEN** `apps/api` source code references `document` or `window`
- **THEN** TypeScript reports a compilation error

#### Scenario: Workers API used in shared code
- **WHEN** `packages/shared` source code references a Workers-only type not in the shared config
- **THEN** TypeScript reports a compilation error

### Requirement: Root-level script orchestration
The monorepo root SHALL provide scripts to run dev servers, build all packages, lint, format, typecheck, test, and deploy from a single entry point.

#### Scenario: Full build from root
- **WHEN** `pnpm build` is run from the monorepo root
- **THEN** all packages build in dependency order and produce their outputs without errors

#### Scenario: Parallel typecheck
- **WHEN** `pnpm typecheck` is run from the monorepo root
- **THEN** TypeScript checks every package and reports errors from any package that fails

### Requirement: Feature packages are independent of application environments
A workspace feature package SHALL NOT import from `apps/*`. It SHALL NOT refer to an application's binding names, variable names or optional-feature identifiers. The Cloudflare bindings and configuration it needs SHALL be declared in its own minimal types and supplied by the application that uses it.

#### Scenario: Package source references an application
- **WHEN** a file under `packages/` imports a module from `apps/api` or `apps/web`
- **THEN** a workspace check run by `pnpm lint` (and therefore CI) fails and names the offending import

#### Scenario: Package used with differently named bindings
- **WHEN** an application supplies a package with a rate-limit binding, AI binding or database that has a different name from this template's
- **THEN** the package works without modification, because the application passes the binding in rather than the package reading a fixed name

#### Scenario: Optional-feature removal leaves packages intact
- **WHEN** `pnpm customize` removes any optional feature listed in its manifest
- **THEN** no file under a server feature package needs an edit for typecheck and tests to pass

### Requirement: Feature packages are testable in isolation
Each server feature package SHALL have its own tests that run through `pnpm -r run test` without starting the application. Those tests SHALL NOT call Workers AI or any remote Cloudflare service.

#### Scenario: Package tests run without the app
- **WHEN** `pnpm --filter <feature package> test` is run
- **THEN** the package's tests execute and pass, and no `apps/*` module is loaded

### Requirement: Applications are reference compositions
`apps/api` SHALL serve as an example composition. It declares the environment type and the bindings, owns the system prompts, model choice and sign-up policy, and mounts routes provided by feature packages. Behavior reachable over HTTP SHALL be the same whether a route is defined in the app or mounted from a package.

#### Scenario: Typed client sees package routes
- **WHEN** a route defined by a feature package is mounted in `apps/api`
- **THEN** the SPA's typed API client infers that route's request and response types, exactly as it does for app-defined routes

#### Scenario: Extraction preserves HTTP behavior
- **WHEN** the existing API test suite runs against `apps/api` after a route moves into a package
- **THEN** the same requests produce the same status codes, response bodies and headers as before the move
