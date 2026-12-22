# observability Specification

## Purpose

Defines how request logs, distributed traces, and grouped failures are collected for each deployed environment so production issues can be diagnosed from data that was already being recorded.

## Requirements

### Requirement: Per-run AI telemetry for chat
Every chat model run SHALL emit one structured event that records the model, the reasoning effort (when one was requested), token usage (input, output and total when the provider reports them), the finish reason, the run duration, the time to the first streamed text, the conversation id (when the conversation is persisted), the user id, and how many history turns were sent and how many were trimmed to fit the context budget.

#### Scenario: Completed streamed reply
- **WHEN** an authenticated user sends a chat message and the reply streams to completion
- **THEN** one AI run event is emitted with the model, the token usage, a finish reason, the run duration and the time to first text

#### Scenario: Reasoning effort requested
- **WHEN** the chat request selects a reasoning effort for a model that supports it
- **THEN** the AI run event records that effort

#### Scenario: History trimmed
- **WHEN** the conversation history exceeds the context budget and older turns are dropped before the model call
- **THEN** the AI run event records the number of turns sent and the number of turns trimmed

#### Scenario: Provider reports no usage
- **WHEN** the provider's response carries no token usage
- **THEN** the AI run event is still emitted, without usage fields, rather than with zeros

### Requirement: Chat run outcome is recorded
The AI run event SHALL record the outcome of the run as completed, aborted or failed. An aborted run SHALL record the abort reason when one is known. A failed run SHALL record a structured error with a message and a reason, and SHALL NOT expose internal error details to the client.

#### Scenario: Client disconnects mid-stream
- **WHEN** the client goes away while the reply is still streaming
- **THEN** the AI run event records the outcome as aborted, with the duration up to the abort

#### Scenario: Model call fails
- **WHEN** the model provider returns an error during the run
- **THEN** the AI run event records the outcome as failed with a structured error, and the error is logged at error level

### Requirement: Telemetry for streams that outlive the response
AI run telemetry SHALL be emitted after the run finishes, even when the run finishes after the request's own event has been emitted. The AI run event SHALL carry the request id of the request that started it, so the two events can be joined, and its emission SHALL NOT be lost when the Worker returns the response before the stream ends.

#### Scenario: Long streamed reply
- **WHEN** a chat reply keeps streaming after the request handler has returned and the request event has been emitted
- **THEN** a separate AI run event is emitted when the stream ends, and it carries the originating request id

#### Scenario: Request event unchanged
- **WHEN** a chat request is served
- **THEN** the request's own wide event is still emitted once, with the route, status and user, as for any other `/api/*` request

### Requirement: Per-step telemetry for agent tasks
Each step of an agent task (generating code, running it in the sandbox, saving to a conversation) SHALL emit one structured event that records the task instance id, the step name, the step duration and its outcome. The code-generation step SHALL also record the model, token usage and finish reason, as chat runs do.

#### Scenario: Successful agent task
- **WHEN** an agent task generates code, runs it and saves the result to a conversation
- **THEN** one event per step is emitted, each with the task instance id, the step name, the duration and a completed outcome, and the generate event also carries the model and token usage

#### Scenario: Sandbox step fails
- **WHEN** running the generated code in the sandbox throws
- **THEN** the run step's event records a failed outcome with a structured error

#### Scenario: Step retried
- **WHEN** the code-generation step fails and is retried
- **THEN** each attempt emits its own event, so failed attempts remain visible

### Requirement: No prompt or completion content by default
AI telemetry SHALL NOT include prompt text, system prompts, conversation history or completion text unless content capture is explicitly enabled for that environment. With content capture enabled, captured content SHALL be limited to the user's new turn and the reply, truncated to a fixed maximum length, and SHALL pass through log redaction.

#### Scenario: Default configuration
- **WHEN** a chat run is recorded in an environment with no content-capture setting
- **THEN** the AI run event contains metadata only, with no message or reply text

#### Scenario: Content capture enabled
- **WHEN** content capture is enabled for an environment and a chat run is recorded
- **THEN** the AI run event includes the user's new turn and the reply, each truncated to the maximum length and redacted, and never the system prompt or earlier history

### Requirement: Optional OTLP trace export
Each deployed environment SHALL be able to export its Worker traces and logs to an external OpenTelemetry (OTLP) destination such as Braintrust, set up per environment. Export SHALL be off unless a destination is configured for that environment, SHALL NOT require a vendor SDK in the Worker, and SHALL keep the existing trace sampling rates.

#### Scenario: No destination configured
- **WHEN** an environment is deployed without an export destination
- **THEN** traces and logs are kept in Workers Observability only and nothing is sent to an external endpoint

#### Scenario: Destination configured for production
- **WHEN** an OTLP destination is configured and named for production
- **THEN** production traces, sampled at the production rate, and logs including AI run events are exported to it, while staging is unaffected

#### Scenario: Template without evals
- **WHEN** a new project is created with the `evals` optional feature removed
- **THEN** it has no export destination settings or export docs, and AI run telemetry still works
