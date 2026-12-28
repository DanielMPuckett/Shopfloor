# Data pipeline builder

Copies, cleans and reshapes data on a schedule.

- **Group:** Data studio, Data
- **Who uses it:** Data engineers
- **Existing products:** Fivetran, Alteryx, dbt, Airflow
- **Status:** Selected, not built

## What it must do

- Read from files, databases and APIs.
- Clean, join and reshape with visual steps or SQL.
- Load only what is new.
- Retry and continue after a failure.
- Show where every column came from.

**It is finished when** a load stopped halfway continues without lost or repeated rows.

## How it interacts with the system

- **Receives:** `dataset`, `service`, `secret-ref`
- **Produces:** `dataset`, `log`
- **Saves:** It uses the same visual builder as every other pipeline. Progress marks are in the project database.
- **Limits and approvals:** Writing back to an outside system needs approval.
- **Works with:** [Data quality checks](../data-studio/data-quality-checks.md), [Local data warehouse](../data-studio/local-data-warehouse.md), [Custom tables](../project-and-product-planning/custom-tables.md)

## How it is used in a pipeline

Each night it copies new orders, cleans the addresses, checks the result and refreshes the dashboard.

**The step passes when** row counts agree between source and destination.

```yaml
- type: custom
  name: data-pipeline-builder
  exec: shopfloor tool data-pipeline-builder sync
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Airbyte: core concepts](https://docs.airbyte.com/platform/using-airbyte/core-concepts)
- [Airflow: a simple data pipeline](https://airflow.apache.org/docs/apache-airflow/stable/tutorial/pipeline.html)

## Building notes for the Data studio group

- **Possible building blocks:** DuckDB, dbt Core, Perspective, Observable Plot, Great Expectations
- **Do not write from scratch:** Query engine (DuckDB)
- **What Shopfloor adds:** Data checks act as pipeline gates, and data jobs use the same visual builder.
