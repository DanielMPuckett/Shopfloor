# Incident response playbooks

Guides and automates the steps after an alert.

- **Group:** Detection and log analysis, Cyber security
- **Who uses it:** Blue team
- **Existing products:** Cortex XSOAR, Splunk SOAR, TheHive
- **Status:** Selected, not built

## What it must do

- Provide editable step lists for common incidents.
- Mix automatic steps with human decisions.
- Assign roles and time limits.
- Record each action with its time.
- Produce a timeline and lessons learned.

**It is finished when** a practice phishing incident can be run from alert to closing report with every action recorded.

## How it interacts with the system

- **Receives:** `alert`, `evidence`
- **Produces:** `case`, `task`, `document`
- **Saves:** Playbooks are ordinary Shopfloor pipelines in the shared library.
- **Limits and approvals:** Blocking accounts, computers or addresses always pauses for a person.
- **Works with:** [Timeline and case manager](../forensics/timeline-and-case-manager.md), [On-call alerts](../monitoring/on-call-alerts.md), [Endpoint monitor](../detection-and-log-analysis/endpoint-monitor.md)

## How it is used in a pipeline

An alert picks the matching playbook, evidence is gathered at once, and a person approves each step that affects a system.

**The step passes when** all required steps are complete or skipped with a reason.

```yaml
- type: custom
  name: incident-response-playbooks
  exec: shopfloor tool incident-response-playbooks status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Cortex XSOAR: playbooks](https://xsoar.pan.dev/docs/playbooks/playbooks-overview)
- [Cortex XSOAR: incident lifecycle](https://xsoar.pan.dev/docs/incidents/incident-xsoar-incident-lifecycle)

## Building notes for the Detection and log analysis group

- **Possible building blocks:** DuckDB, Vector, YARA-X, osquery
- **Do not write from scratch:** Pattern engines (YARA-X)
- **What Shopfloor adds:** Test a detection rule against recorded attacks, like a unit test.
