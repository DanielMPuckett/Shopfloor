# Server configuration manager

Keeps many machines set up the same way.

- **Group:** Containers and infrastructure, IT
- **Who uses it:** IT staff, DevOps engineers
- **Existing products:** Ansible, Chef, Puppet, Salt
- **Status:** Selected, not built

## What it must do

- Describe the wanted state of machines in readable files.
- Show what would change before changing it.
- Apply to groups of machines with a limit on how many at once.
- Report machines that drifted.
- Run existing Ansible playbooks.

**It is finished when** a second run of the same settings changes nothing.

## How it interacts with the system

- **Receives:** `project-files`, `host`, `secret-ref`
- **Produces:** `log`, `test-run`
- **Saves:** Settings are project files. Machine groups come from the asset list.
- **Limits and approvals:** Preview is the default. Applying to real machines needs approval.
- **Works with:** [Script library](../terminal-and-remote-access/script-library.md), [Asset inventory](../service-desk-and-device-management/asset-inventory.md), [Virtual machine manager](../safe-sandbox/virtual-machine-manager.md)

## How it is used in a pipeline

A pipeline tries new settings on a virtual machine, then on one real server, then on the rest after approval.

**The step passes when** the second run reports no changes and no failures.

```yaml
- type: custom
  name: server-configuration-manager
  exec: shopfloor tool server-configuration-manager check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Ansible playbooks](https://docs.ansible.com/projects/ansible/latest/playbook_guide/playbooks_intro.html)
- [Ansible glossary](https://docs.ansible.com/ansible/latest/reference_appendices/glossary.html)

## Building notes for the Containers and infrastructure group

- **Possible building blocks:** dockerode, Podman, Kubernetes client, OpenTofu
- **Do not write from scratch:** Container engines, provider plugins
- **What Shopfloor adds:** Infrastructure plans pass the same rules and approvals as code.
