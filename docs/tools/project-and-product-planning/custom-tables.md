# Custom tables

Builds small databases with forms and several views.

- **Group:** Project and product planning, Project and product planning
- **Who uses it:** Everyone
- **Existing products:** Airtable, Notion, Smartsheet
- **Status:** Selected, not built

## What it must do

- Create tables with many field types, links and formulas.
- Show them as grid, board, calendar, gallery or form.
- Filter, group and sort.
- Import and export CSV and Excel.
- Start a pipeline when a row changes.

**It is finished when** a linked two-table database with a form and a calendar can be made without code.

## How it interacts with the system

- **Receives:** `dataset`, `text`
- **Produces:** `dataset`, `task`
- **Saves:** Tables are in a local database file the user can copy or open elsewhere.
- **Limits and approvals:** Agents need permission for each table, and bulk deletes always ask.
- **Works with:** [Internal app builder](../project-and-product-planning/internal-app-builder.md), [Database client](../database-workbench/database-client.md), [Dashboard builder](../data-studio/dashboard-builder.md)

## How it is used in a pipeline

A new form row starts a pipeline, and the result is written back into the same row.

**The step passes when** all required fields are filled and every link points to a real row.

```yaml
- type: custom
  name: custom-tables
  exec: shopfloor tool custom-tables validate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Airtable: introduction to the basics](https://support.airtable.com/articles/1747995963-introduction-to-airtable-basics)
- [Airtable: linked records](https://www.airtable.com/guides/build/connect-data-with-linked-records)

## Building notes for the Project and product planning group

- **Possible building blocks:** Existing board, Frappe Gantt, FullCalendar, DuckDB, rrweb
- **Do not write from scratch:** Nothing large
- **What Shopfloor adds:** Task progress comes from real pipeline results instead of manual updates.
