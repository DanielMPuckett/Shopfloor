# Data quality checks

Tests data against rules and flags bad records.

- **Group:** Data studio, Data
- **Who uses it:** Data engineers, QA testers
- **Existing products:** Great Expectations, Monte Carlo, Soda
- **Status:** Selected, not built

## What it must do

- Suggest rules by looking at the data.
- Check types, ranges, uniqueness and links.
- Notice unusual changes in size or values.
- Show the failing rows.
- Keep a pass history.

**It is finished when** a file with five planted faults has all five found, and the clean version passes.

## How it interacts with the system

- **Receives:** `dataset`
- **Produces:** `test-run`, `finding`, `dataset`
- **Saves:** Rules are project files. Failing rows are kept separately for review.
- **Limits and approvals:** Data is never corrected silently. A fix is a visible step.
- **Works with:** [Data pipeline builder](../data-studio/data-pipeline-builder.md), [Test data generator](../qa-workspace/test-data-generator.md), [Local data warehouse](../data-studio/local-data-warehouse.md)

## How it is used in a pipeline

Bad rows are set aside, good rows continue, and a task lists what needs fixing.

**The step passes when** every must-pass rule holds and the set-aside rows stay below the limit.

```yaml
- type: custom
  name: data-quality-checks
  exec: shopfloor tool data-quality-checks check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Great Expectations: overview](https://docs.greatexpectations.io/docs/core/introduction/gx_overview/)
- [Great Expectations: checking a schema](https://docs.greatexpectations.io/docs/reference/learn/data_quality_use_cases/schema/)

## Building notes for the Data studio group

- **Possible building blocks:** DuckDB, dbt Core, Perspective, Observable Plot, Great Expectations
- **Do not write from scratch:** Query engine (DuckDB)
- **What Shopfloor adds:** Data checks act as pipeline gates, and data jobs use the same visual builder.
