# Script library

Stores reusable scripts and runs them on one or many machines.

- **Group:** Terminal and remote access, IT
- **Who uses it:** IT staff, DevOps engineers
- **Existing products:** Rundeck, Ansible, PowerShell
- **Status:** Selected, not built

## What it must do

- Store shell, PowerShell and Python scripts with descriptions and typed inputs.
- Create a script from nothing or from a copy of a built-in one. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Try a script in the run space first.
- Run one script on many machines and show each result.
- Keep versions and say which one ran.
- Schedule a script while Shopfloor or the server is running.

**It is finished when** one script runs on three machines, and the result shows which version ran and which machine failed.

## How it interacts with the system

- **Receives:** `text`, `host`, `secret-ref`
- **Produces:** `log`, `test-run`
- **Saves:** Scripts live in the shared library at a fixed version, as other shared tools do.
- **Limits and approvals:** A script runs on other machines only after a person approves its version.
- **Works with:** [Terminal](../terminal-and-remote-access/terminal.md), [Server configuration manager](../containers-and-infrastructure/server-configuration-manager.md), [Isolated run space](../safe-sandbox/isolated-run-space.md)

## How it is used in a pipeline

A maintenance pipeline runs a disk-space script on each server and opens a task for any that is nearly full.

**The step passes when** the script succeeds on every chosen machine.

```yaml
- type: custom
  name: script-library
  exec: shopfloor tool script-library run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Rundeck: working with jobs](https://docs.rundeck.com/docs/learning/getting-started/jobs/index.html)
- [Ansible playbooks](https://docs.ansible.com/projects/ansible/latest/playbook_guide/playbooks_intro.html)

## Building notes for the Terminal and remote access group

- **Possible building blocks:** xterm.js, ssh2, noVNC, node-pty
- **Do not write from scratch:** SSH encryption (ssh2)
- **What Shopfloor adds:** Any remote command can become a pipeline step with a recorded result.
