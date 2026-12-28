# Server connection manager

Saves servers, opens secure sessions and moves files.

- **Group:** Terminal and remote access, IT
- **Who uses it:** IT staff, developers
- **Existing products:** PuTTY, Termius, WinSCP, FileZilla
- **Status:** Selected, not built

## What it must do

- Save servers in folders with their sign-in method.
- Open SSH sessions, forward ports and pass through a gateway.
- Browse, copy and compare files.
- Check and remember each server's identity.
- Open one command on several servers.

**It is finished when** a connection through a gateway works, and a changed server identity stops the connection with a clear warning.

## How it interacts with the system

- **Receives:** `host`, `secret-ref`
- **Produces:** `log`, `project-files`, `evidence`
- **Saves:** Server details are in the local database. Keys and passwords are in the vault.
- **Limits and approvals:** Agents need approval for each server. Production servers always pause for a person.
- **Works with:** [Terminal](../terminal-and-remote-access/terminal.md), [Password and secrets vault](../code-and-dependency-security/password-and-secrets-vault.md), [Script library](../terminal-and-remote-access/script-library.md)

## How it is used in a pipeline

A pipeline connects to a staging server, copies a build, restarts the service and checks that it answers.

**The step passes when** the remote command returns success and the copied files match by hash.

```yaml
- type: custom
  name: server-connection-manager
  exec: shopfloor tool server-connection-manager run-remote
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Termius](https://termius.com/)
- [WinSCP command line](https://winscp.net/eng/docs/commandline)

## Building notes for the Terminal and remote access group

- **Possible building blocks:** xterm.js, ssh2, noVNC, node-pty
- **Do not write from scratch:** SSH encryption (ssh2)
- **What Shopfloor adds:** Any remote command can become a pipeline step with a recorded result.
