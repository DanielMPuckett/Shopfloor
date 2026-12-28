# Product analytics

Shows how people use an app, with funnels, heatmaps and replays.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Product owners, designers
- **Existing products:** Amplitude, Mixpanel, Hotjar, PostHog
- **Status:** Selected, not built

## What it must do

- Collect chosen events from the user's own apps.
- Show funnels, return visits and paths.
- Replay sessions with private text hidden.
- Draw click maps.
- Compare groups and feature versions.

**It is finished when** a known set of test visits gives exactly the expected funnel numbers.

## How it interacts with the system

- **Receives:** `service`, `dataset`
- **Produces:** `dataset`, `metric`, `document`
- **Saves:** Events go to the user's own server or are imported from files, never to a third party.
- **Limits and approvals:** Visitor consent and a keep-for period are built in. Text fields are hidden by default.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Feature flags](../delivery-and-release/feature-flags.md), [Dashboard builder](../data-studio/dashboard-builder.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

After a release, a pipeline compares sign-up completion with the week before and opens a task if it fell.

**The step passes when** the chosen measure did not drop more than the limit.

```yaml
- type: custom
  name: product-analytics
  exec: shopfloor tool product-analytics compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [PostHog: getting started](https://posthog.com/docs/product-analytics/start-here)
- [Amplitude: funnels with session replay](https://amplitude.com/docs/quick-guides/find-funnel-friction-with-session-replay)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
