# Work board and backlog

Tracks tasks through custom stages, with sprints and automation.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Developers, project managers, product owners
- **Existing products:** Jira, Linear, Trello, Asana
- **Status:** Selected, not built

## What it must do

- Add custom stages, fields and task types to the existing Board.
- Plan sprints and set work limits.
- Link tasks to runs, bugs and pull requests.
- Attach any item from any tool to a task, with where it came from.
- Automate moves with rules.
- Import from Jira, Trello and CSV.

**It is finished when** an imported Trello board works fully, and tasks move by themselves as runs finish.

## How it interacts with the system

- **Receives:** `any`
- **Produces:** `task`
- **Saves:** This extends the Board's existing project database.
- **Limits and approvals:** Agents may update their own task. Changing priorities is a person's choice.
- **Works with:** [Bug tracker](../qa-workspace/bug-tracker.md), [Timeline and schedule planner](../project-and-product-planning/timeline-and-schedule-planner.md), [Product roadmap](../project-and-product-planning/product-roadmap.md)

## How it is used in a pipeline

Moving a task to Ready starts its pipeline. The task moves to Done only when the required checks pass.

**The step passes when** the task has a clear goal, acceptance rules and no unfinished blocker.

```yaml
- type: custom
  name: work-board-and-backlog
  exec: shopfloor tool work-board-and-backlog check-ready
```

This action is built. It checks the goal, the acceptance rules and unfinished blockers. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Jira: kanban tutorial](https://www.atlassian.com/agile/tutorials/how-to-do-kanban-with-jira)
- [Jira: use your kanban backlog](https://support.atlassian.com/jira-software-cloud/docs/use-your-kanban-backlog/)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
