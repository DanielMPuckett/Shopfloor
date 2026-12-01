# ADR-002: Local-First Architecture

## Status

Accepted

## Context

Shopfloor's target users are individual developers who run AI coding agents against their
own codebases. These codebases frequently contain proprietary, confidential, or pre-release
code. The agents generate full conversation transcripts — including the code itself, the
developer's prompts, and the agent's reasoning — that may contain sensitive information.

The trust model for v1 is: **the developer's machine is the trust boundary**. Any data that
leaves the machine, even to a Shopfloor-operated service, requires explicit, informed consent
from the developer.

Alternatives considered for state storage:

**Cloud-hosted state (SaaS model)**: Enables cross-device sync and team dashboards. However,
it requires developers to trust a third party with their code and agent transcripts, adds a
cloud dependency that breaks Shopfloor if the service is down, and introduces compliance
concerns for developers under NDA or working in regulated industries.

**Local state with optional cloud sync**: More flexible, but significantly increases v1 scope.
The sync and conflict-resolution problem is non-trivial, especially for agent transcripts
and grade history.

**Environment files for credentials**: Storing API keys in `.env` files is a common pattern
but is unsafe — `.env` files are frequently committed by accident, and they are in plaintext
on disk. Using the OS keychain is the correct solution for desktop applications.

## Decision

All Shopfloor state is **local to the developer's machine**:

- **Per-project runtime state** (Projects, Tasks, Runs, Worktree sessions, port assignments,
  full agent conversation transcripts, grade history, improvement loop history) is stored in
  a SQLite database at `<repo>/.shopfloor/state.db`. This file is gitignored and never leaves
  the developer's machine.

- **Credentials** (API keys, OAuth tokens) are stored exclusively in the OS keychain:
  - macOS: Keychain
  - Windows: Credential Manager
  - Linux: SecretService (libsecret)
  
  Access is via Electron's `safeStorage` API or `keytar`. Credentials are never written to
  disk as plaintext, never stored in `shopfloor.yaml`, and never stored in environment files.

- **Telemetry is opt-in** at first launch. If opted in, telemetry collects only:
  - Crash reports (Electron unhandled exceptions)
  - Aggregate usage statistics: runs per day, step types used, provider distribution
  
  Telemetry never collects: task content, file content, prompts, model responses, or credentials.

## Consequences

- **No cross-device sync in v1**: A developer's Shopfloor instance on one machine does not
  know about runs on another machine. This is an explicit non-goal for v1.

- **Team collaboration via source control**: Teams who want to share pipeline definitions
  commit `shopfloor.yaml` to their repo. Each team member runs their own Shopfloor instance.
  Shopfloor is not a collaboration platform — it is a local execution engine.

- **Opt-in telemetry limits usage signal**: Because most users will keep telemetry off, the
  project maintainers have limited visibility into real-world usage patterns. Bugs and
  feature requests come from GitHub Issues rather than telemetry dashboards.

- **`shopfloor.yaml` must remain secret-free**: The local-first model works because
  `shopfloor.yaml` is designed to be committed to source control. If a user accidentally
  puts a credential in it, it will be committed. The spec and UI wizard explicitly warn
  against this, and Shopfloor validates that no known credential patterns appear in the file.
