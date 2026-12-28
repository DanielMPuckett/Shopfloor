# On-call alerts

Sends alerts to the right person and escalates if ignored.

- **Group:** Monitoring, IT
- **Who uses it:** IT staff, DevOps engineers
- **Existing products:** PagerDuty, Opsgenie
- **Status:** Selected, not built

## What it must do

- Decide who hears about which alert and when.
- Escalate if nobody answers.
- Join related alerts into one.
- Keep a rota with swaps and quiet hours.
- Record who answered and what they did.

**It is finished when** an ignored alert reaches the second person on time, and 50 related alerts arrive as one.

## How it interacts with the system

- **Receives:** `alert`
- **Produces:** `task`, `alert`, `document`
- **Saves:** The rota and history are in the local database or on the optional server.
- **Limits and approvals:** With only the desktop app, alerts show on this computer. Phone messages need the user's own server or mail account.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Incident response playbooks](../detection-and-log-analysis/incident-response-playbooks.md), [Uptime checks](../monitoring/uptime-checks.md), [Metrics dashboards](../monitoring/metrics-dashboards.md)

## How it is used in a pipeline

An alert waits while an agent gathers facts, then reaches a person with the likely cause attached.

**The step passes when** somebody accepted the alert within the time limit.

```yaml
- type: custom
  name: on-call-alerts
  exec: shopfloor tool on-call-alerts status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [PagerDuty: escalation policy basics](https://support.pagerduty.com/main/docs/escalation-policies)
- [PagerDuty: incidents overview](https://support.pagerduty.com/main/docs/incidents)

## Building notes for the Monitoring group

- **Possible building blocks:** OpenTelemetry, Prometheus, uPlot, DuckDB
- **Do not write from scratch:** Metric storage
- **What Shopfloor adds:** An alert opens a task with the logs attached.
