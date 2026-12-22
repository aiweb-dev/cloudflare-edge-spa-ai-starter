# Spec Delta

## ADDED Requirements

### Requirement: Manually triggered eval workflow
A GitHub Actions workflow SHALL run the eval suite when triggered manually, using Cloudflare credentials from repository secrets. Its results MUST be available from the run (job summary and an uploaded results file). It MUST NOT run on push, on schedule or as part of deploys.

#### Scenario: Manual run
- **WHEN** a maintainer triggers the eval workflow manually on a branch with the eval secrets configured
- **THEN** the eval suite runs against that branch and the per-case results appear in the job summary and as a workflow artifact

#### Scenario: Push does not run evals
- **WHEN** a commit is pushed to `main`
- **THEN** no eval workflow job calls a model

### Requirement: Opt-in pull request eval check
An eval check for pull requests SHALL exist but stay off unless a repository variable turns it on. When it is on, it MUST run only for pull requests that change the chat system prompt, the model allowlist or context budget, or the eval files. It MUST compare the base branch with the pull request head and post or update one comment with the before/after results.

#### Scenario: Off by default
- **WHEN** a pull request changes the chat system prompt in a repository that has not set the enabling variable
- **THEN** the eval check does not run and no model is called

#### Scenario: Relevant change with the check on
- **WHEN** the enabling variable is set and a pull request changes the chat system prompt
- **THEN** the check evaluates the base and head and posts one pull request comment with per-case before/after results and the pass rate for each

#### Scenario: Unrelated change
- **WHEN** the enabling variable is set and a pull request changes only UI files
- **THEN** the eval check does not run

#### Scenario: Comment is updated, not duplicated
- **WHEN** the check runs again after a new commit on the same pull request
- **THEN** it updates its existing comment instead of adding another

#### Scenario: Base branch has no evals yet
- **WHEN** the check runs on a pull request whose base branch has no eval setup
- **THEN** the comment shows the head results and says there is no baseline

### Requirement: Eval checks are isolated from the default checks
The default PR quality checks SHALL NOT call models or need eval secrets. The eval check MUST NOT expose secrets to code from forked pull requests: when secrets are unavailable it is skipped, not failed. Only the eval job MAY write pull request comments.

#### Scenario: Forked pull request
- **WHEN** the eval check is on and a pull request comes from a fork without access to repository secrets
- **THEN** the eval check is skipped with a notice and the default checks run normally

#### Scenario: Default checks need no eval secrets
- **WHEN** a pull request runs the default lint, typecheck and test checks in a repository without eval secrets
- **THEN** those checks pass without calling any model
