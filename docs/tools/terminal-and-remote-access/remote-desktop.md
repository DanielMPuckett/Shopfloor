# Remote desktop

Views and controls another computer's screen.

- **Group:** Terminal and remote access, IT
- **Who uses it:** IT staff, support staff
- **Existing products:** TeamViewer, AnyDesk, Microsoft Remote Desktop
- **Status:** Selected, not built

## What it must do

- View and control a computer over RDP and VNC.
- Adjust quality for slow links and switch screens.
- Share the clipboard and files only when allowed.
- Show the person at the other end that they are being viewed.
- Record a session if both sides agree.

**It is finished when** a Windows and a Linux computer can both be controlled, and the viewed computer always shows a notice.

## How it interacts with the system

- **Receives:** `host`, `secret-ref`
- **Produces:** `evidence`, `image`
- **Saves:** Connection settings are local. Recordings are saved only when started by a person.
- **Limits and approvals:** Agents cannot start an unattended session on someone else's computer.
- **Works with:** [Help desk](../service-desk-and-device-management/help-desk.md), [Virtual machine manager](../safe-sandbox/virtual-machine-manager.md), [Server connection manager](../terminal-and-remote-access/server-connection-manager.md)

## How it is used in a pipeline

A pipeline step pauses with a button that opens the right computer. The person does the manual part and marks it done.

**The step passes when** the person marks the step finished, with a screenshot attached when required.

```yaml
- type: custom
  name: remote-desktop
  exec: shopfloor tool remote-desktop open
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Apache Guacamole: using it](https://guacamole.apache.org/doc/gug/using-guacamole.html)
- [Microsoft: enable Remote Desktop](https://learn.microsoft.com/en-us/windows-server/remote/remote-desktop-services/remotepc/remote-desktop-allow-access)

## Building notes for the Terminal and remote access group

- **Possible building blocks:** xterm.js, ssh2, noVNC, node-pty
- **Do not write from scratch:** SSH encryption (ssh2)
- **What Shopfloor adds:** Any remote command can become a pipeline step with a recorded result.
