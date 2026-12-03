# Spec Delta

## Purpose

Defines which optional features a new project can drop, what each removal takes with it, and the guarantee that the remaining project still typechecks and passes its tests.

## ADDED Requirements

### Requirement: Removable features
The template SHALL define these removable features: the code sandbox, agent tasks, the Email Service integration, and social login. Each feature SHALL declare its dependencies on other features. Removing a feature SHALL also remove every feature that depends on it, and the plan SHALL say so before any file changes.

#### Scenario: Sandbox removal cascades
- **WHEN** the user removes the code sandbox
- **THEN** agent tasks are removed with it, because agent tasks execute code in the sandbox, and the plan lists both

#### Scenario: Independent features
- **WHEN** the user removes the Email Service integration alone
- **THEN** the sandbox and agent tasks are untouched

### Requirement: Complete removal
Removing a feature SHALL remove its bindings and variables from the top level, `env.staging` and `env.staging.previews` of the Wrangler configuration, its type declarations, its routes and exports, its tests, its shared schemas and its documentation. It SHALL also remove migrations, container and Durable Object entries that exist only for that feature.

#### Scenario: Config blocks
- **WHEN** the sandbox is removed
- **THEN** no sandbox binding, container or Durable Object entry remains in any environment block of the Wrangler configuration

#### Scenario: Docs and tests
- **WHEN** a feature is removed
- **THEN** its test files are deleted and no documentation page describes it as available

### Requirement: Remaining project stays green
After any supported combination of removals, the project SHALL pass lint, typecheck, tests and a dry-run build of the Worker bundle for production and staging. The binding-drift check between the typed environment and the Wrangler configuration SHALL still pass.

#### Scenario: Sandbox and agent tasks removed
- **WHEN** a project is created without the sandbox
- **THEN** typecheck and tests pass with no references to the removed code

#### Scenario: All features removed
- **WHEN** a project is created with every optional feature removed
- **THEN** sign-in and chat still work in tests

### Requirement: Migrations stay valid
Removing a feature SHALL NOT edit an existing database or Durable Object migration that other features rely on. Durable Object migration entries for removed classes SHALL be dropped only because the project has never been deployed.

#### Scenario: Fresh project
- **WHEN** a feature with a Durable Object class is removed from a project that has never deployed
- **THEN** the class does not appear in the migrations list

### Requirement: Removal is previewable
The plan for a removal SHALL be printable without changing any file, listing every file to delete and every region to cut.

#### Scenario: Plan only
- **WHEN** removal is run with the dry-run flag
- **THEN** the files and regions are listed and the working tree is unchanged
