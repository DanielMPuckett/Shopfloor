# Timeline and schedule planner

Plans dates, dependencies and workload.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Project managers
- **Existing products:** Microsoft Project, Smartsheet, monday.com
- **Status:** Selected, not built

## What it must do

- Show tasks on a timeline with links between them.
- Find the chain of tasks that sets the end date.
- Plan around work hours and days off.
- Compare the plan with what really happened.
- Suggest dates from past runs.

**It is finished when** delaying one task moves every dependent task and shows the new end date.

## How it interacts with the system

- **Receives:** `task`, `dataset`
- **Produces:** `document`, `task`
- **Saves:** Dates are fields on Board tasks. Saved plans are kept for comparison.
- **Limits and approvals:** Agents may suggest a new plan but do not move dates themselves.
- **Works with:** [Work board and backlog](../project-and-product-planning/work-board-and-backlog.md), [Product roadmap](../project-and-product-planning/product-roadmap.md), [Dashboard builder](../data-studio/dashboard-builder.md)

## How it is used in a pipeline

Each week a pipeline updates the forecast from finished work and warns about tasks that threaten the date.

**The step passes when** no task starts before the work it depends on, and the end date is still possible.

```yaml
- type: custom
  name: timeline-and-schedule-planner
  exec: shopfloor tool timeline-and-schedule-planner check-plan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Smartsheet: dependencies](https://help.smartsheet.com/articles/765727-enabling-dependencies-using-predecessors)
- [Microsoft Project: show the critical path](https://support.microsoft.com/en-us/project/show-the-critical-path-of-your-project-in-project)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
