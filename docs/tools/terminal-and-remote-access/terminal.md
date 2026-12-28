# Terminal

Tabbed command line with history, search and reusable commands.

- **Group:** Terminal and remote access, IT
- **Who uses it:** Developers, IT staff, security testers
- **Existing products:** Windows Terminal, iTerm2, Warp
- **Status:** Selected, not built

## What it must do

- Open tabs and split panes with the system's own shells.
- Search output and history.
- Save commands with fill-in values.
- Link file paths, errors and addresses to the right screen.
- Reopen sessions in the same folders after a restart.

**It is finished when** a full-screen program, colored output and 100,000 lines of output all work on the three systems.

## How it interacts with the system

- **Receives:** `text`
- **Produces:** `log`, `text`
- **Saves:** Saved commands belong to the project or the shared library. Output is kept only if the user chooses.
- **Limits and approvals:** An agent's terminal stays in its worktree and follows the command rules. Risky commands pause for a person.
- **Works with:** [Script library](../terminal-and-remote-access/script-library.md), [Server connection manager](../terminal-and-remote-access/server-connection-manager.md), [Development environment manager](../code-workspace/development-environment-manager.md)

## How it is used in a pipeline

A person selects a command that worked and turns it into a pipeline step with its folder and variables filled in.

**The step passes when** the command ends with the expected exit code.

```yaml
- type: custom
  name: terminal
  exec: shopfloor tool terminal run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Windows Terminal: panes](https://learn.microsoft.com/en-us/windows/terminal/panes)
- [Warp: windows and tabs](https://docs.warp.dev/terminal/windows/)

## Building notes for the Terminal and remote access group

- **Possible building blocks:** xterm.js, ssh2, noVNC, node-pty
- **Do not write from scratch:** SSH encryption (ssh2)
- **What Shopfloor adds:** Any remote command can become a pipeline step with a recorded result.
