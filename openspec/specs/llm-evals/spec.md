# llm-evals Specification

## Purpose

Lets developers measure whether changes to the chat system prompt, the model allowlist or the context budget make answers better or worse. It runs versioned eval cases against real allowlisted models outside the test suite, and production chat traffic can be reviewed by people.

## Requirements

### Requirement: Local eval command
The repository SHALL provide a `pnpm eval` command that runs the eval cases against real Workers AI models through the environment's AI Gateway. It MUST run outside the Worker and outside `pnpm test`, and it MUST NOT require an account with any eval or tracing vendor. Cloudflare credentials are the only account it needs.

#### Scenario: Eval run with Cloudflare credentials
- **WHEN** a developer with a Cloudflare account id, an API token with Workers AI access and a gateway id in the eval environment runs `pnpm eval`
- **THEN** every eval case runs against each configured model and a pass/fail summary per case and model is printed

#### Scenario: No eval vendor account
- **WHEN** `pnpm eval` runs on a machine that has never signed in to an eval or tracing vendor
- **THEN** the run completes without prompting for a vendor login or API key

### Requirement: Missing credentials fail fast
The eval commands SHALL check for the Cloudflare account id and API token before calling any model. If either is missing, they MUST exit non-zero with a message naming the missing variable and where to set it. The credentials MUST NOT be read from the Worker's `.dev.vars`.

#### Scenario: API token missing
- **WHEN** `pnpm eval` runs without a Cloudflare API token in its environment
- **THEN** it exits non-zero before any model request and names the missing variable and the eval env file

### Requirement: Evals send what production sends
Each eval case SHALL reach the model in the form a production chat request would: the server-owned chat system prompt, the history trimmed to the production context budget, the model's reasoning effort mapped the same way, and routing through the configured AI Gateway. Eval requests MUST carry gateway metadata that marks them as eval traffic.

#### Scenario: System prompt matches production
- **WHEN** the chat system prompt is changed in the API app and `pnpm eval` runs
- **THEN** the eval requests use the changed prompt without any edit to the eval files

#### Scenario: Long history is trimmed
- **WHEN** an eval case supplies prior turns whose combined length exceeds the production context budget
- **THEN** the oldest turns are dropped as production would and the newest user turn is always sent

#### Scenario: Eval traffic is identifiable in the gateway
- **WHEN** an eval request reaches AI Gateway
- **THEN** its gateway metadata marks it as eval traffic, separate from user chat

### Requirement: Only allowlisted models and efforts
An eval run SHALL accept only models in the chat model allowlist, and only reasoning efforts that model supports, using the same validation as the chat API. Any other model or effort MUST fail that configuration with an error that names it, without a model request.

#### Scenario: Model outside the allowlist
- **WHEN** the eval configuration names a model that is not in the allowlist
- **THEN** that configuration fails with an error naming the model and no request is sent for it

#### Scenario: Unsupported effort
- **WHEN** the eval configuration pairs a model with a reasoning effort it does not list
- **THEN** that configuration fails with an error naming the model and effort

### Requirement: Side-by-side model comparison
One eval run SHALL be able to evaluate the same cases against several allowlisted models, or one model at several efforts. The results MUST present each model-and-effort combination as its own column for every case.

#### Scenario: Two models compared
- **WHEN** the eval configuration lists two allowlisted models and `pnpm eval` runs
- **THEN** the results show each case's output and pass/fail for both models next to each other

### Requirement: Versioned eval cases
Eval cases SHALL live in the repository as reviewable configuration files. A case MUST be able to provide prior conversation turns as well as the new user message.

#### Scenario: Adding a case
- **WHEN** a developer adds a case to the eval case files and runs `pnpm eval`
- **THEN** the new case appears in the results without any code change

#### Scenario: Multi-turn case
- **WHEN** a case supplies prior user and assistant turns
- **THEN** the model receives those turns before the new user message

### Requirement: Deterministic scoring
Every eval run SHALL score outputs with deterministic checks that make no model calls. The checks cover: a fenced code block where the case asks for code, length bounds, no refusal of a benign request, and well-formed Markdown.

#### Scenario: Code requested but not fenced
- **WHEN** a case asks for code and the model replies with code that is not in a fenced block
- **THEN** that case fails its code-block check

#### Scenario: Deterministic checks are free
- **WHEN** `pnpm eval` runs without the judge enabled
- **THEN** the only model requests are the ones that produce the evaluated replies

### Requirement: Opt-in LLM judge
Model-graded scoring (rubric and factuality checks) SHALL run only through a separate, explicitly named command. The grader MUST be a Workers AI model reached through the same AI Gateway and credentials, so no third-party LLM API key is needed.

#### Scenario: Default run skips the judge
- **WHEN** a developer runs `pnpm eval`
- **THEN** no model-graded check runs and no grader request is made

#### Scenario: Judge enabled
- **WHEN** a developer runs the judge command
- **THEN** the deterministic checks and the model-graded checks both run, and the grader requests go through the configured AI Gateway

#### Scenario: No OpenAI key needed
- **WHEN** the judge command runs on a machine with no OpenAI or other third-party LLM API key
- **THEN** the model-graded checks still run

### Requirement: Response caching
Eval runs SHALL cache model responses locally, keyed by everything that affects the request: model, effort, system prompt and messages. A repeated, unchanged case then makes no billed request. A run MUST be able to bypass the cache explicitly.

#### Scenario: Repeat run is served from cache
- **WHEN** `pnpm eval` runs twice with no change to cases, prompt or models
- **THEN** the second run makes no model requests for the cached cases and marks them as cached

#### Scenario: Prompt change invalidates the cache
- **WHEN** the chat system prompt changes between two runs
- **THEN** the second run requests fresh responses

#### Scenario: Cache bypass
- **WHEN** a developer runs the eval with caching disabled
- **THEN** every case requests a fresh response

### Requirement: Results stay local
Eval results SHALL be viewable in a local results viewer. Eval commands MUST NOT upload results, share links or send usage telemetry to any vendor. Offline eval results MUST NOT be sent to the online review tool.

#### Scenario: Viewing results
- **WHEN** a developer opens the results viewer after a run
- **THEN** the latest run's cases, outputs and scores are shown from local storage

#### Scenario: No upload
- **WHEN** any eval command runs
- **THEN** no result data or usage telemetry is sent to an eval vendor's service

### Requirement: Opt-in red teaming
The repository SHALL provide a separate red-team command that probes the chat setup (system prompt and allowlisted model) for prompt injection, jailbreaks and system-prompt extraction. It MUST NOT run as part of `pnpm eval`. Attack generation and grading MUST use Workers AI through the configured gateway, not a vendor's hosted generation service.

#### Scenario: Red team run
- **WHEN** a developer runs the red-team command
- **THEN** generated attacks run against the production prompt and model setup, and a report lists which attack categories succeeded

#### Scenario: Default eval excludes red teaming
- **WHEN** a developer runs `pnpm eval`
- **THEN** no red-team attacks are generated or sent

### Requirement: Tests never call real models
`pnpm test` SHALL NOT call Workers AI, AI Gateway or any eval vendor. The eval harness MUST have offline tests that check request construction, allowlist validation and caching with the network mocked. They MUST also check that every model and effort in the eval configuration is in the current allowlist.

#### Scenario: Test suite is offline
- **WHEN** `pnpm test` runs without Cloudflare credentials or network access
- **THEN** the eval harness tests pass

#### Scenario: Model removed from the allowlist
- **WHEN** a model is removed from the chat allowlist but is still listed in the eval configuration
- **THEN** `pnpm test` fails and names the model

### Requirement: Online review of production traces
Production chat traces exported to Braintrust SHALL be reviewable there by people (review queues) and by online scorers on sampled traffic. The Worker and the eval runner MUST NOT include a Braintrust SDK or Braintrust credentials. Without the trace export set up, nothing about the Worker changes.

#### Scenario: Reviewing production traffic
- **WHEN** trace export to Braintrust is configured for an environment and a developer follows the documented review setup
- **THEN** sampled production chat traces appear in a Braintrust review queue with online scores attached

#### Scenario: No Braintrust dependency
- **WHEN** the Worker bundle and the eval runner's dependencies are inspected
- **THEN** neither contains a Braintrust package or credential

### Requirement: Removable evals feature
The whole eval setup SHALL be an optional `evals` feature in `pnpm customize`: eval files, commands, CI workflow and docs. A project created without it MUST pass lint, typecheck, tests, build and Worker dry-runs, and it MUST contain no eval commands, workflow or eval dependency.

#### Scenario: Project created without evals
- **WHEN** a project is created with the `evals` feature removed
- **THEN** its checks pass and it has no `pnpm eval` command, no eval workflow and no eval dependency

#### Scenario: Project created with evals
- **WHEN** a project is created with the `evals` feature kept
- **THEN** its checks pass and `pnpm eval` is available
