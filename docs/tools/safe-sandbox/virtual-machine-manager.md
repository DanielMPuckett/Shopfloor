# Virtual machine manager

Creates, copies, saves and restores whole computers on your computer.

- **Group:** Safe sandbox, Used by every field
- **Who uses it:** IT staff, security testers
- **Existing products:** VMware Workstation, VirtualBox, Hyper-V
- **Status:** Selected, not built

## What it must do

- Create Linux and Windows guests from an image file.
- Start, pause, copy, snapshot and restore a machine.
- Set memory, processors, disks and shared folders.
- Offer isolated, host-only and internet network modes.
- Open a screen and a terminal to the guest.

**It is finished when** a Linux guest can be created, changed, and restored to its first snapshot with the change gone.

## How it interacts with the system

- **Receives:** `project-files`, `text`
- **Produces:** `host`, `log`
- **Saves:** Machine settings live in the project. Disk images stay in the local data folder because they are large.
- **Limits and approvals:** Creating and deleting machines needs approval unless the pipeline made them itself.
- **Works with:** [Isolated run space](../safe-sandbox/isolated-run-space.md), [Practice targets](../safe-sandbox/practice-targets.md), [Network simulator](../network-lab-and-packet-analyzer/network-simulator.md)

## How it is used in a pipeline

A pipeline restores a clean machine, installs the app's setup file, runs the install tests and throws the machine away.

**The step passes when** the guest starts within its time limit and the install test returns success.

```yaml
- type: custom
  name: virtual-machine-manager
  exec: shopfloor tool virtual-machine-manager run-in-guest
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [VirtualBox: working with virtual machines](https://www.virtualbox.org/manual/topics/working-with-vms.html)
- [VirtualBox: first steps](https://www.virtualbox.org/manual/ch01.html)

## Building notes for the Safe sandbox group

- **Possible building blocks:** sandbox-runtime, smolvm or Lima, QuickJS
- **Do not write from scratch:** The virtual machine layer
- **What Shopfloor adds:** The same sandbox serves AI agents, tests, malware analysis and practice targets.
