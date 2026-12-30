# Isolated run space

Runs any command, app or AI agent with limits on files and network, then resets.

- **Group:** Safe sandbox, Used by every field
- **Who uses it:** Developers, security testers, AI agent users
- **Existing products:** Docker Desktop, Windows Sandbox, sandbox-runtime
- **Status:** Being built. The command works on all three systems; the screen and the lesson follow.

## What it must do

- Run a command, app or agent with chosen folders, network addresses, memory and time.
- Block everything that was not allowed and record each blocked attempt.
- Save a snapshot and reset to it in seconds.
- Work without Docker on Windows, macOS and Linux.
- Show live output and stop the run at any time.

**It is finished when** a test program that tries to read a forbidden file and reach a forbidden address fails at both, and both attempts are recorded.

## How it interacts with the system

- **Receives:** `project-files`, `binary`, `text`
- **Produces:** `log`, `evidence`
- **Saves:** Limits are saved per project in the pipeline file. Snapshots and run logs stay in the local data folder.
- **Limits and approvals:** Widening the limits always needs a person. An agent cannot change its own limits.
- **Works with:** [Virtual machine manager](../safe-sandbox/virtual-machine-manager.md), [Malware analyzer](../reverse-engineering-and-malware-analysis/malware-analyzer.md), [Practice targets](../safe-sandbox/practice-targets.md)

## How it is used in a pipeline

An agent installs an unknown package inside the run space, the tests run there, and the changes leave only when the checks pass.

**The step passes when** the command ends with the expected exit code and made no blocked attempts.

```yaml
- type: custom
  name: isolated-run-space
  exec: shopfloor tool isolated-run-space run --command="npm test"
```

A step for an agent, a command or tests can use it too, with `run_space: true`. Then an agent runs its commands here, and blocked attempts are shown but don't fail the step.

```yaml
- type: invoke-model
  name: build
  model: anthropic/claude-sonnet-5-6
  run_space: true
- type: run-tests
  name: test
  command: npm test
  run_space: true
```

The limits are in `run_space` in the pipeline file (ADR-022). See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Claude Code: choose a sandbox environment](https://code.claude.com/docs/en/sandbox-environments)
- [Windows Sandbox](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/)

## Building notes for the Safe sandbox group

- **Possible building blocks:** sandbox-runtime, smolvm or Lima, QuickJS
- **Do not write from scratch:** The virtual machine layer
- **What Shopfloor adds:** The same sandbox serves AI agents, tests, malware analysis and practice targets.
