# Spec Delta

## Purpose

Defines first-run local setup and a read-only environment check, so a new or forked project can run locally with one command and common problems explain themselves.

## ADDED Requirements

### Requirement: First-run setup
The setup command SHALL create the local environment file from the example when it does not exist, replacing the placeholder auth secret with a newly generated random value, ensure the static assets directory named in the Wrangler configuration exists (the local dev server refuses to start without it), and SHALL apply the local database migrations. It SHALL NOT call the Cloudflare API.

#### Scenario: Fresh clone
- **WHEN** setup runs in a project with no local environment file
- **THEN** the file exists with a random secret and the local database has the schema

#### Scenario: Assets directory missing
- **WHEN** setup runs in a project whose assets directory has not been built yet
- **THEN** the directory is created empty and the local dev server can start

#### Scenario: Existing environment file
- **WHEN** setup runs and the environment file already exists
- **THEN** the file is not modified and the command says so

### Requirement: Setup is repeatable
Running setup again SHALL leave existing secrets and data unchanged and SHALL apply only migrations that have not been applied.

#### Scenario: Second run
- **WHEN** setup runs twice in a row
- **THEN** the second run reports nothing to do

### Requirement: Doctor checks
The doctor command SHALL report, without changing anything, whether: the Node.js and pnpm versions are supported, the local environment file has every required key and no placeholder secret, the local database has been migrated, the static assets directory exists, and (only when asked) Docker is running for the container-enabled dev mode. Each failed check SHALL print the command that fixes it. It SHALL exit non-zero when a required check fails.

#### Scenario: Placeholder secret
- **WHEN** the environment file still holds the placeholder auth secret
- **THEN** doctor fails that check and prints how to generate a secret

#### Scenario: Docker not required
- **WHEN** doctor runs without the Docker option and Docker is stopped
- **THEN** the Docker check is not reported as a failure

### Requirement: Optional account checks
Doctor MAY report the Cloudflare login state and plan when the user asks for account checks. These checks SHALL be read-only, SHALL never be required for setup, and SHALL be skipped silently when no login exists unless explicitly requested.

#### Scenario: No login, no flag
- **WHEN** doctor runs by default on a machine with no Cloudflare login
- **THEN** it does not fail and does not mention the login as a problem
