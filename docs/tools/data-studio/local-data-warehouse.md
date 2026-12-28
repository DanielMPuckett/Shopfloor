# Local data warehouse

Queries large files and many sources together with SQL.

- **Group:** Data studio, Data
- **Who uses it:** Data analysts, data engineers
- **Existing products:** Snowflake, BigQuery, Databricks, DuckDB
- **Status:** Selected, not built

## What it must do

- Query CSV, Parquet, JSON, Excel and databases together.
- Handle files larger than memory.
- Save queries as reusable steps with a map of what depends on what.
- Keep earlier versions of results.
- Show how long each part took.

**It is finished when** a 20-gigabyte file joins with a database table on an ordinary laptop.

## How it interacts with the system

- **Receives:** `dataset`, `secret-ref`
- **Produces:** `dataset`
- **Saves:** Data stays in local files. Saved queries are in the project.
- **Limits and approvals:** Original files are never changed.
- **Works with:** [Data pipeline builder](../data-studio/data-pipeline-builder.md), [Database client](../database-workbench/database-client.md), [Dashboard builder](../data-studio/dashboard-builder.md)

## How it is used in a pipeline

New files land in a folder, the pipeline adds them, rebuilds the affected tables and runs the data checks.

**The step passes when** every table builds and passes its checks.

```yaml
- type: custom
  name: local-data-warehouse
  exec: shopfloor tool local-data-warehouse build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [DuckDB: data import](https://duckdb.org/docs/lts/guides/performance/import)
- [DuckDB: file formats](https://duckdb.org/docs/1.4/guides/performance/file_formats)

## Building notes for the Data studio group

- **Possible building blocks:** DuckDB, dbt Core, Perspective, Observable Plot, Great Expectations
- **Do not write from scratch:** Query engine (DuckDB)
- **What Shopfloor adds:** Data checks act as pipeline gates, and data jobs use the same visual builder.
