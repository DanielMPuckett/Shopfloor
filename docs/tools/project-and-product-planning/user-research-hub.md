# User research hub

Runs surveys and prototype tests, and organizes what users said.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Designers, product owners
- **Existing products:** Maze, UserTesting, Dovetail
- **Status:** Selected, not built

## What it must do

- Build surveys and prototype tasks.
- Record sessions with consent.
- Tag quotes and group them into themes.
- Link each conclusion to the people who said it.
- Hide names and remove a person's data on request.

**It is finished when** any conclusion opens the exact quotes behind it, and deleting a participant removes all their data.

## How it interacts with the system

- **Receives:** `design`, `text`, `video`
- **Produces:** `document`, `dataset`, `task`
- **Saves:** Sessions and notes stay local, with personal data kept separate.
- **Limits and approvals:** Consent is required before recording. Remote surveys need the user's own server or an exported form.
- **Works with:** [Prototype builder](../design-studio/prototype-builder.md), [Product roadmap](../project-and-product-planning/product-roadmap.md), [Product analytics](../project-and-product-planning/product-analytics.md)

## How it is used in a pipeline

Transcripts enter a pipeline, an agent suggests tags, a person corrects them, and themes become roadmap ideas.

**The step passes when** every conclusion has at least the chosen number of supporting quotes.

```yaml
- type: custom
  name: user-research-hub
  exec: shopfloor tool user-research-hub check-evidence
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Maze: prototype testing](https://maze.co/guides/prototype-testing/)
- [Maze: research methods](https://maze.co/guides/ux-research/methods/)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
