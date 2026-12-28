# Product roadmap

Ranks ideas, links them to feedback and shows what comes next.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Product owners
- **Existing products:** Productboard, Aha!
- **Status:** Selected, not built

## What it must do

- Collect ideas and link them to feedback.
- Score them by value, effort and confidence.
- Show now, next and later views.
- Turn a chosen idea into tasks.
- Export a clean version for others.

**It is finished when** every item on the roadmap can be traced to its feedback and forward to its tasks.

## How it interacts with the system

- **Receives:** `text`, `document`, `dataset`
- **Produces:** `document`, `task`
- **Saves:** Ideas and scores are in the project database.
- **Limits and approvals:** Scores suggested by an agent are labeled and never reorder the roadmap on their own.
- **Works with:** [User research hub](../project-and-product-planning/user-research-hub.md), [Work board and backlog](../project-and-product-planning/work-board-and-backlog.md), [Product analytics](../project-and-product-planning/product-analytics.md)

## How it is used in a pipeline

New feedback is matched to ideas by an agent, and a person reviews the matches once a week.

**The step passes when** each planned item has a reason, a score and an owner.

```yaml
- type: custom
  name: product-roadmap
  exec: shopfloor tool product-roadmap check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Aha!: how to create a roadmap](https://www.aha.io/roadmapping/guide/product-roadmap)
- [Productboard: organize customer feedback](https://www.productboard.com/blog/how-to-organize-customer-feedback/)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
