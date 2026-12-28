# Database client

Connects to databases to browse, edit and query.

- **Group:** Database workbench, Software engineering
- **Who uses it:** Developers, data analysts, IT staff
- **Existing products:** DataGrip, DBeaver, TablePlus
- **Status:** Selected, not built

## What it must do

- Connect to PostgreSQL, MySQL, SQLite, SQL Server and DuckDB.
- Browse, filter and edit rows with a review before saving.
- Write queries with completion and saved snippets.
- Show the query plan.
- Import and export CSV, JSON and Parquet.

**It is finished when** an edit to ten rows shows the exact change, saves together and can be undone.

## How it interacts with the system

- **Receives:** `dataset`, `secret-ref`, `text`
- **Produces:** `dataset`, `text`
- **Saves:** Connections are local with passwords in the vault. Saved queries can live in the project.
- **Limits and approvals:** Connections are read-only for agents by default. Production changes always pause for a person.
- **Works with:** [Schema designer](../database-workbench/schema-designer.md), [Migration manager](../database-workbench/migration-manager.md), [Dashboard builder](../data-studio/dashboard-builder.md)

## How it is used in a pipeline

A pipeline runs a saved query and passes the result to a check or a chart.

**The step passes when** the query succeeds and returns the expected number or shape of rows.

```yaml
- type: custom
  name: database-client
  exec: shopfloor tool database-client query
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [DBeaver: SQL editor](https://dbeaver.com/docs/dbeaver/SQL-Editor/)
- [DBeaver: data editor](https://dbeaver.com/docs/dbeaver/Data-Editor/)
- [DataGrip: data editor and viewer](https://www.jetbrains.com/help/datagrip/data-editor-and-viewer.html)

## Building notes for the Database workbench group

- **Possible building blocks:** pg, mysql2, DuckDB, PGlite, DBML, Monaco
- **Do not write from scratch:** Database engines and drivers
- **What Shopfloor adds:** Test a migration on a throwaway PGlite copy before it runs.
