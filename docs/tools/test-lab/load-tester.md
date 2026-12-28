# Load tester

Measures how an app behaves with many users.

- **Group:** Test lab, Software engineering
- **Who uses it:** QA testers, DevOps engineers
- **Existing products:** LoadRunner, NeoLoad, k6, JMeter
- **Status:** Selected, not built

## What it must do

- Describe user journeys and how many users arrive.
- Support steady, rising and sudden load.
- Show response times, errors and server load together.
- Compare with an earlier run.
- Import HAR and OpenAPI files.

**It is finished when** a test against a sample service reports the same response-time figures as a second load tool within 5 percent.

## How it interacts with the system

- **Receives:** `service`, `text`, `capture`
- **Produces:** `test-run`, `metric`
- **Saves:** Journeys and limits are project files. Measurements are kept to show the trend.
- **Limits and approvals:** Only local or authorized targets are allowed, with a maximum rate a person sets.
- **Works with:** [Metrics dashboards](../monitoring/metrics-dashboards.md), [Request tracing](../monitoring/request-tracing.md), [API client](../api-client-and-web-traffic-inspector/api-client.md)

## How it is used in a pipeline

Before a release, the pipeline starts the app, runs ten minutes of load and compares it with the last release.

**The step passes when** 95 percent of requests finish within the limit and errors stay below the limit.

```yaml
- type: custom
  name: load-tester
  exec: shopfloor tool load-tester load
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [k6: test for performance](https://grafana.com/docs/k6/latest/examples/get-started-with-k6/test-for-performance/)
- [k6: design your load profile](https://grafana.com/docs/learning-paths/establish-k6-baseline/design-load-profile/)

## Building notes for the Test lab group

- **Possible building blocks:** Playwright, fast-check, Schemathesis, autocannon, axe-core
- **Do not write from scratch:** Browsers, native debuggers
- **What Shopfloor adds:** A failing input is saved as a permanent regression test.
