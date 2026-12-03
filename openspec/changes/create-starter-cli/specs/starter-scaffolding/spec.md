# Spec Delta

## Purpose

Defines the `npm create` command that turns the template into a new, customized project on a developer's machine, without touching any Cloudflare account.

## ADDED Requirements

### Requirement: Create command
Running the package's create command with a target directory SHALL produce a new project in that directory from a pinned template release, customized per the user's choices, with dependencies installed and local development set up. The command SHALL work when started through npm, pnpm or yarn.

#### Scenario: Interactive create
- **WHEN** a user runs `npm create <name> my-app` in a terminal and answers the prompts
- **THEN** `my-app/` contains a customized project and the command prints how to start local development

#### Scenario: Target directory not empty
- **WHEN** the target directory exists and contains files
- **THEN** the command stops before writing anything and says why

### Requirement: Pinned template source
The command SHALL fetch the template from a tagged release of the template repository. A released version of the command SHALL always fetch the tag recorded when it was published. The user MAY choose another tag or branch with a flag.

#### Scenario: Default source
- **WHEN** the command runs without a source flag
- **THEN** the project is built from the tag recorded in the installed command version

#### Scenario: Source unreachable
- **WHEN** the template cannot be downloaded
- **THEN** the command exits non-zero, names the source it tried, and leaves no partial project behind

### Requirement: Non-interactive mode
Every prompt SHALL have an equivalent flag. When all required values are provided by flags, or when a no-prompt flag is set, the command SHALL NOT wait for input. Missing required values in non-interactive mode SHALL produce an error that lists them.

#### Scenario: Agent-driven create
- **WHEN** the command runs with flags for name, features and no-prompt mode
- **THEN** it completes without reading from standard input

#### Scenario: Missing value
- **WHEN** no-prompt mode is set and the project name is not given
- **THEN** the command exits non-zero and lists the missing flag

### Requirement: Dry run
With a dry-run flag the command SHALL print every action it would take (download, renames, removed features, commands to run) and SHALL NOT create the target directory, install dependencies or run any command that changes the project. To show the template's own plan it MAY unpack the template into a temporary directory outside the project, which it removes before exiting.

#### Scenario: Dry run output
- **WHEN** the command runs with the dry-run flag
- **THEN** the target directory is not created and the output lists the planned actions

#### Scenario: Dry run leaves no temporary files
- **WHEN** a dry run finishes
- **THEN** any temporary directory it used has been removed

### Requirement: No Cloudflare account access
The command SHALL NOT call the Cloudflare API, create or modify Cloudflare resources, set remote secrets, deploy, or require a Cloudflare login. It SHALL NOT ask for an API token.

#### Scenario: Logged-out machine
- **WHEN** the command runs on a machine with no Cloudflare login
- **THEN** it completes successfully

#### Scenario: Next steps
- **WHEN** the command finishes
- **THEN** it points to the go-live runbook for the steps that need a Cloudflare account

### Requirement: Template state reset
A new project SHALL NOT inherit the template repository's own planning and tooling state: its OpenSpec changes, its git history, local agent settings, and the create tooling itself. Project guidance files that describe the template (such as agent instructions) SHALL be reduced to guidance that applies to the new project. The command SHALL initialize a fresh git repository unless told not to.

#### Scenario: Clean planning state
- **WHEN** a project is created
- **THEN** it contains no change directories from the template repository and none of the template's git history

#### Scenario: Skip git
- **WHEN** the command runs with the no-git flag
- **THEN** no repository is initialized

### Requirement: Prerequisite check
Before writing files the command SHALL verify the supported Node.js version and that pnpm is available. When pnpm is missing it SHALL stop and print how to install it, and SHALL NOT install global tools itself.

#### Scenario: pnpm missing
- **WHEN** pnpm is not on the PATH
- **THEN** the command exits non-zero before creating the project and prints install instructions
