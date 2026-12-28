# Endpoint monitor

Watches processes, files and connections on your computers for threats.

- **Group:** Detection and log analysis, Cyber security
- **Who uses it:** Blue team, IT staff
- **Existing products:** CrowdStrike Falcon, SentinelOne, osquery
- **Status:** Selected, not built

## What it must do

- Show processes, connections, start-up items and file changes.
- Ask questions of one or many computers in SQL.
- Watch for known suspicious behavior.
- Save a normal baseline and show differences.
- Stop a process or cut off a computer on request.

**It is finished when** a test program that adds itself to start-up is noticed and shown with its parent process.

## How it interacts with the system

- **Receives:** `host`
- **Produces:** `alert`, `log`, `evidence`
- **Saves:** Events stay on this computer, or on the user's own server when that is turned on.
- **Limits and approvals:** Stopping a process or isolating a computer needs a person. It adds to antivirus software and does not replace it.
- **Works with:** [Log search and security alerts](../detection-and-log-analysis/log-search-and-security-alerts.md), [Asset inventory](../service-desk-and-device-management/asset-inventory.md), [Device manager](../service-desk-and-device-management/device-manager.md)

## How it is used in a pipeline

An alert starts a pipeline that collects the process details and compares them with the baseline.

**The step passes when** no unapproved difference from the baseline.

```yaml
- type: custom
  name: endpoint-monitor
  exec: shopfloor tool endpoint-monitor compare-baseline
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [osquery documentation](https://osquery.readthedocs.io/)
- [CrowdStrike: what is osquery?](https://www.crowdstrike.com/en-us/cybersecurity-101/it-automation/osquery/)

## Building notes for the Detection and log analysis group

- **Possible building blocks:** DuckDB, Vector, YARA-X, osquery
- **Do not write from scratch:** Pattern engines (YARA-X)
- **What Shopfloor adds:** Test a detection rule against recorded attacks, like a unit test.
