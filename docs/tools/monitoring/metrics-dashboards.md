# Metrics dashboards

Graphs the health of machines and apps.

- **Group:** Monitoring, IT
- **Who uses it:** DevOps engineers, IT staff
- **Existing products:** Datadog, New Relic, Grafana
- **Status:** Selected, not built

## What it must do

- Collect processor, memory, disk and app measurements.
- Accept OpenTelemetry and Prometheus formats.
- Draw live and past graphs.
- Set alerts on limits or unusual change.
- Mark releases on every graph.

**It is finished when** a week of measurements from ten hosts loads in under two seconds.

## How it interacts with the system

- **Receives:** `metric`, `host`, `service`
- **Produces:** `metric`, `alert`, `image`
- **Saves:** Measurements are in a local store that thins out old data. Always-on collection uses the optional server.
- **Limits and approvals:** Agents may read measurements. Changing an alert needs approval.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Request tracing](../monitoring/request-tracing.md), [On-call alerts](../monitoring/on-call-alerts.md), [Dashboard builder](../data-studio/dashboard-builder.md)

## How it is used in a pipeline

After a release, the pipeline compares the graphs with the hour before and goes back if they are worse.

**The step passes when** no chosen measurement is worse than before by more than the limit.

```yaml
- type: custom
  name: metrics-dashboards
  exec: shopfloor tool metrics-dashboards compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Grafana: build your first dashboard](https://grafana.com/docs/grafana/latest/fundamentals/getting-started/first-dashboards/)
- [Grafana: introduction to time series](https://grafana.com/docs/grafana/latest/fundamentals/timeseries/)

## Building notes for the Monitoring group

- **Possible building blocks:** OpenTelemetry, Prometheus, uPlot, DuckDB
- **Do not write from scratch:** Metric storage
- **What Shopfloor adds:** An alert opens a task with the logs attached.
