# Uptime checks

Tests whether sites and services respond.

- **Group:** Monitoring, IT
- **Who uses it:** IT staff, developers
- **Existing products:** Pingdom, UptimeRobot, Uptime Kuma
- **Status:** Selected, not built

## What it must do

- Check web pages, ports, names and certificates on a schedule.
- Test a short user journey.
- Confirm a failure before alerting.
- Show uptime history.
- Create a simple status page.

**It is finished when** a stopped service raises one alert within two checks, and one more message when it returns.

## How it interacts with the system

- **Receives:** `service`, `host`
- **Produces:** `alert`, `metric`, `document`
- **Saves:** History is local. Checks stop when the computer is off unless the optional server runs them.
- **Limits and approvals:** Check only sites the user owns or may test, at a reasonable pace.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [On-call alerts](../monitoring/on-call-alerts.md), [Network troubleshooting kit](../network-lab-and-packet-analyzer/network-troubleshooting-kit.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

A failed check starts the troubleshooting pipeline before a person is woken.

**The step passes when** the service answers correctly within the time limit.

```yaml
- type: custom
  name: uptime-checks
  exec: shopfloor tool uptime-checks check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [UptimeRobot](https://uptimerobot.com/)
- [UptimeRobot: what is a status page?](https://uptimerobot.com/knowledge-hub/monitoring/guide-to-building-a-status-page/)

## Building notes for the Monitoring group

- **Possible building blocks:** OpenTelemetry, Prometheus, uPlot, DuckDB
- **Do not write from scratch:** Metric storage
- **What Shopfloor adds:** An alert opens a task with the logs attached.
