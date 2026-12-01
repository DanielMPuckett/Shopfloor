# ADR-004: Hybrid Agent Execution Model

## Status

Accepted

## Context

Shopfloor supports four AI coding agent providers. These providers were built with
different integration models in mind:

- **Ollama** exposes a local REST API (OpenAI-compatible). It is designed to be called
  programmatically.
- **Anthropic** (Claude Code) provides an official Node.js SDK. Using the SDK is preferred
  over calling the REST API directly because the SDK handles authentication, retries,
  streaming, and type safety.
- **Codex CLI** and **Cursor CLI** are interactive command-line tools designed to be run
  in a terminal by a human. They do not expose a programmatic API. The only way to drive
  them from another program is to spawn them in a PTY (pseudo-terminal) that simulates
  a terminal environment.

The challenge with PTY agents is completion detection: unlike an HTTP request that returns
a response when done, a PTY process may run indefinitely until a human types a command or
presses a key. Shopfloor must reliably know when an agent has finished its work without
human intervention.

## Decision

Use a **hybrid execution model** with two distinct sub-layers:

### SDK / REST Layer

| Provider  | Execution model            |
|-----------|----------------------------|
| Ollama    | HTTP REST API (`fetch`)     |
| Anthropic | `@anthropic-ai/sdk` Node.js SDK |

These providers return structured responses. Completion is unambiguous: the HTTP request
or SDK call resolves (or the stream ends).

### PTY Subprocess Layer

| Provider   | Execution model                      |
|------------|--------------------------------------|
| Codex CLI  | PTY subprocess via `node-pty`        |
| Cursor CLI | PTY subprocess via `node-pty`        |

**Completion detection contract** (applied in this priority order):

1. **Process exit code** (primary): The PTY process exits with code 0 (success) or non-zero
   (failure). This is the most reliable signal and is always used.
2. **Stdout sentinel string** (secondary, configurable): A known string that the agent prints
   to stdout when it considers its work done (e.g., `"SHOPFLOOR_DONE"`). The developer
   configures this per provider in `shopfloor.yaml`. Shopfloor scans stdout in real time.
3. **Timeout** (tertiary, configurable): If the process has not exited or printed the sentinel
   within `timeout_seconds`, Shopfloor sends SIGTERM (or the Windows equivalent) and marks
   the run as timed out.
4. **File sentinel** (quaternary, configurable): The agent writes a file at
   `.shopfloor/done` in the worktree root when it considers its work done. Shopfloor watches
   for this file. Useful for agents that do not cleanly exit but produce a known output file.

## Consequences

- **PTY agents are opaque at runtime**: Unlike SDK/REST agents, PTY agents do not emit
  structured progress events. Shopfloor cannot know which files an agent has modified,
  what tools it called, or how far along it is — only that it is running and (eventually)
  that it exited. Progress reporting for PTY agents is limited to streaming their raw stdout
  to the UI.

- **Transcript storage differs**: SDK/REST agents return structured messages that Shopfloor
  can store verbatim. PTY agents produce raw terminal output (stdout). Both are stored in
  SQLite, but PTY transcripts are stored as raw text rather than structured message arrays.
  The self-improvement agent must handle both formats when reading transcripts.

- **New providers**: Adding a new provider requires choosing its execution model. If the
  provider exposes a REST or SDK API, it uses the SDK/REST layer. If it is an interactive
  CLI, it uses the PTY layer. The two sub-layers are independent and can be extended
  without modifying each other.

- **PTY on Windows**: Windows does not natively support POSIX PTYs. `node-pty` uses the
  Windows ConPTY API on Windows 10+, which is functionally equivalent but has known edge
  cases around ANSI escape sequences. This is a known limitation and is tested on Windows
  CI.
