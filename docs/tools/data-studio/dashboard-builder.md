# Dashboard builder

Builds charts and dashboards by dragging fields.

- **Group:** Data studio, Data
- **Who uses it:** Data analysts, product owners
- **Existing products:** Tableau, Power BI, Looker, Metabase
- **Status:** Selected, not built

## What it must do

- Drag fields to make charts, tables and maps.
- Ask in plain words and see the query used.
- Share filters across a page.
- Define a measure once and reuse it.
- Export pictures, PDF and data.

**It is finished when** a sales file becomes a filtered three-chart dashboard whose numbers match a direct query.

## How it interacts with the system

- **Receives:** `dataset`, `metric`
- **Produces:** `document`, `image`, `dataset`
- **Saves:** Dashboards and measure definitions are project files.
- **Limits and approvals:** Agents see only the tables a dashboard is allowed to use.
- **Works with:** [Local data warehouse](../data-studio/local-data-warehouse.md), [Data quality checks](../data-studio/data-quality-checks.md), [Report builder](../notebooks-and-reports/report-builder.md)

## How it is used in a pipeline

Each Monday a pipeline refreshes the data, checks it and saves a PDF with a short written summary.

**The step passes when** the data is recent enough and the totals match the source.

```yaml
- type: custom
  name: dashboard-builder
  exec: shopfloor tool dashboard-builder refresh
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Metabase: introduction to dashboards](https://www.metabase.com/docs/latest/dashboards/introduction)
- [Power BI: get started](https://learn.microsoft.com/en-us/power-bi/fundamentals/service-get-started)

## Building notes for the Data studio group

- **Possible building blocks:** DuckDB, dbt Core, Perspective, Observable Plot, Great Expectations
- **Do not write from scratch:** Query engine (DuckDB)
- **What Shopfloor adds:** Data checks act as pipeline gates, and data jobs use the same visual builder.
