# Request tracing

Follows one request through every service to find delays.

- **Group:** Monitoring, IT
- **Who uses it:** Developers, DevOps engineers
- **Existing products:** Datadog, Dynatrace, Jaeger
- **Status:** Selected, not built

## What it must do

- Collect traces in the OpenTelemetry format.
- Show each request as a time chart across services.
- Find the slowest and failing parts.
- Draw which service calls which.
- Jump from a trace to its logs and code.

**It is finished when** a planted delay in one of four services is found from a single trace.

## How it interacts with the system

- **Receives:** `service`, `metric`, `log`
- **Produces:** `metric`, `finding`, `diagram`
- **Saves:** Traces are local and limited by age and size.
- **Limits and approvals:** Request contents are hidden unless the user turns them on for a test.
- **Works with:** [Metrics dashboards](../monitoring/metrics-dashboards.md), [Load tester](../test-lab/load-tester.md), [Debugger and profiler](../test-lab/debugger-and-profiler.md)

## How it is used in a pipeline

The load test runs with tracing on, and the slowest part goes to the agent with its code location.

**The step passes when** no part of the request takes longer than its limit.

```yaml
- type: custom
  name: request-tracing
  exec: shopfloor tool request-tracing check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OpenTelemetry: observability primer](https://opentelemetry.io/docs/concepts/observability-primer/)
- [Jaeger: architecture](https://www.jaegertracing.io/docs/1.76/architecture/)

## Building notes for the Monitoring group

- **Possible building blocks:** OpenTelemetry, Prometheus, uPlot, DuckDB
- **Do not write from scratch:** Metric storage
- **What Shopfloor adds:** An alert opens a task with the logs attached.
