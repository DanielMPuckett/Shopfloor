# ADR-016: Agents work freely inside the run's own copy

## Status

Accepted

## Context

An agent step runs while nobody watches, so nobody can answer a request for permission. Without any
permission set, Claude refused every edit and the run still said "success". With all permissions
granted, an agent could change anything on the computer.

## Decision

An agent step may change files in the run's own copy of the project (its worktree) without asking.
Whatever would need a person's approval beyond that is refused, and the agent is told why. Every
other use of a model, such as grading, gets text only.

| | Change files | Run commands |
|---|---|---|
| Claude | In the copy only | In Claude Code's sandbox: writes in the copy and the temporary folder, no network |
| Codex | In the copy only | In Codex's sandbox: the same limits |
| Ollama | In the copy only, with Shopfloor's own file tools | No |
| Grok Build | In the copy only | In Grok Build's sandbox: writes in the copy, the temporary folders and Grok Build's own folder, **with** network. Not on Windows |

- **Where Claude has no sandbox** (Windows, and Linux without `bubblewrap` and `socat`), it can still
  edit files. Of its commands, only the simple ones that Claude Code can see are harmless run, such
  as listing files. The rest are refused.
- **Grok Build has no sandbox on Windows**, so it gets no commands there, and its own rules limit its
  edits to the copy. A permission rule in the user's own Grok Build or Claude settings can widen that.
  On Linux it needs `bubblewrap`. Without its sandbox it refuses to start.
- **Named pipes in `/tmp` make Grok Build hang on Linux** (seen with version 1.0.116), and running .NET
  programs leave some there. Shopfloor hides them from Grok Build while it runs.
- **When Grok Build asks for something it may not do**, it ends its work, so the step fails and says
  what it asked for. The others are told no and carry on.
- **MCP servers from the user's own Grok Build settings** are blocked, except on macOS and Linux in a
  step that has a server attached. Grok Build can't tell the two apart there.
- **`shopfloor-terminal`** is a tool that a step can attach. Its commands run with the user's full
  rights. Attaching it to a step is the approval.
- **MCP servers** attached to a step run with the user's full rights too. With Grok Build on macOS and
  Linux they run inside its sandbox.
- The file tools can't touch git's own files. Shopfloor commits when the run ends.

## What this does not protect against

- Agents can read files outside the copy, and what they read is sent to the model's provider.
- Later shell and test steps run with the user's full rights, including on code an agent just wrote.
- The sandboxes belong to Claude Code, Codex and Grok Build, whose makers don't call them a complete security
  boundary.

So this guards against mistakes, not against a model that means harm.

## Consequences

- A tool added later has to say where it can work: `RunContext.canEdit` is true only for a pipeline's
  agent steps, and `worktreePath` is the only place it may change.
- Claude's hook that refuses edits outside the copy applies even if the user's own Claude settings
  allow them. Commands the user's own settings allow stay in the sandbox.
