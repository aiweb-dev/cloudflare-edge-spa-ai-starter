# Spec Delta

## Purpose

Defines how the template's built-in name is replaced with the forker's project name, so a new project has no leftover template identifiers and still builds and passes its tests.

## ADDED Requirements

### Requirement: Rename across the project
Renaming SHALL replace the template name in Worker names, Workflow names, container names, bucket and database names, AI Gateway names, workspace package scopes, imports, test fixtures and documentation. Names in every environment block (production, staging, previews) SHALL stay consistent with each other's naming pattern.

#### Scenario: Wrangler names
- **WHEN** the project is renamed to `acme-chat`
- **THEN** the production Worker is `acme-chat` and the staging Worker, Workflow and container names carry the `-staging` suffix pattern the template used

#### Scenario: Workspace imports
- **WHEN** the project is renamed
- **THEN** every `@<old-scope>/*` import and dependency is changed to the new scope and a clean install resolves them

### Requirement: Name validation
The new name SHALL be validated against the constraints of every place it is used: lowercase letters, digits and hyphens, a letter first, and short enough for the longest derived name (including suffixes). An invalid name SHALL be rejected with the rule it broke, before any file changes.

#### Scenario: Invalid characters
- **WHEN** the requested name contains uppercase letters or underscores
- **THEN** the command rejects it and changes nothing

#### Scenario: Derived name too long
- **WHEN** adding a suffix would push any derived name over its limit
- **THEN** the command rejects the name and states the limit

### Requirement: No template name remains
After a rename, a verification pass SHALL search the project, excluding installed dependencies, lockfile history and version control data, for the old name. Any remaining occurrence SHALL fail the run and be listed with its file and line.

#### Scenario: Complete rename
- **WHEN** a rename finishes
- **THEN** the verification pass reports zero occurrences of the old name

### Requirement: Rename is repeatable
Running the rename again with the same name SHALL change nothing and succeed.

#### Scenario: Idempotent run
- **WHEN** the rename is run twice with the same new name
- **THEN** the second run reports no changes
