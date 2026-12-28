# Internal app builder

Makes simple tools on top of databases and APIs.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Developers, IT staff
- **Existing products:** Retool, Appsmith, Budibase
- **Status:** Selected, not built

## What it must do

- Drag tables, forms, charts and buttons onto a page.
- Connect them to databases, APIs and pipelines.
- Add simple logic.
- Test with sample data.
- Run inside Shopfloor or export as a normal web app.

**It is finished when** an order lookup tool with an edit form is built and used without writing a server.

## How it interacts with the system

- **Receives:** `dataset`, `service`, `design`
- **Produces:** `app-build`, `project-files`
- **Saves:** Apps are project files. Data stays in its original source.
- **Limits and approvals:** Each button that changes data shows what it will do. Secrets stay in the vault.
- **Works with:** [Custom tables](../project-and-product-planning/custom-tables.md), [Database client](../database-workbench/database-client.md), [Visual website builder](../design-studio/visual-website-builder.md)

## How it is used in a pipeline

A button in an internal app starts a pipeline with the form's values, such as preparing a refund for approval.

**The step passes when** every data connection works and each action has a test.

```yaml
- type: custom
  name: internal-app-builder
  exec: shopfloor tool internal-app-builder test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Retool: introduction to classic apps](https://docs.retool.com/apps/quickstart)
- [Appsmith: introduction](https://docs.appsmith.com/)
- [Budibase: what is Budibase?](https://docs.budibase.com/docs/what-is-budibase)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
