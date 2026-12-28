# Attack simulator

Runs a small known attack technique to see whether defenses notice.

- **Group:** Attack and defense exercises, Cyber security
- **Who uses it:** Red team, Blue team
- **Existing products:** AttackIQ, Pentera, Atomic Red Team, Caldera
- **Status:** Selected, not built

## What it must do

- Choose a technique from the public ATT&CK list.
- Explain what it does and what it leaves behind.
- Run one small test on a lab machine.
- Check whether a detection noticed.
- Clean up and prove it.

**It is finished when** a test runs on a lab machine, its detection fires, and the machine returns to its starting state.

## How it interacts with the system

- **Receives:** `host`, `case`
- **Produces:** `evidence`, `log`, `finding`
- **Saves:** Results and times are saved so detections can be compared later.
- **Limits and approvals:** Runs only on lab machines or authorized hosts, with approval for each technique.
- **Works with:** [Coverage map](../attack-and-defense-exercises/coverage-map.md), [Detection rule editor](../detection-and-log-analysis/detection-rule-editor.md), [Virtual machine manager](../safe-sandbox/virtual-machine-manager.md)

## How it is used in a pipeline

The pipeline restores a lab machine, runs a technique, searches the logs for the alert and updates the Coverage map.

**The step passes when** the expected alert appears within the time limit and clean-up succeeds.

```yaml
- type: custom
  name: attack-simulator
  exec: shopfloor tool attack-simulator run-test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Atomic Red Team: atomic tests](https://www.atomicredteam.io/atomic-red-team)
- [Invoke-Atomic: adversary emulation](https://github.com/redcanaryco/invoke-atomicredteam/wiki/Adversary-Emulation)

## Building notes for the Attack and defense exercises group

- **Possible building blocks:** MITRE ATT&CK data, Atomic Red Team
- **Do not write from scratch:** Attack test library (Atomic Red Team)
- **What Shopfloor adds:** Red actions and Blue alerts share one timeline.
