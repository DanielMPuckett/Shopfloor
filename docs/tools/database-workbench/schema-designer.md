# Schema designer

Draws tables and relations, and writes the database code.

- **Group:** Database workbench, Software engineering
- **Who uses it:** Developers, data engineers
- **Existing products:** dbdiagram, MySQL Workbench, ER/Studio
- **Status:** Selected, not built

## What it must do

- Draw tables, columns, keys and relations.
- Keep the drawing and a text version in step.
- Read an existing database into a drawing.
- Write database code for several engines.
- Warn about missing keys and unindexed links.

**It is finished when** a real database is read in, drawn, written out and rebuilt with the same structure.

## How it interacts with the system

- **Receives:** `dataset`, `text`, `diagram`
- **Produces:** `project-files`, `diagram`, `image`
- **Saves:** The schema is a text file in the project.
- **Limits and approvals:** Drawing changes nothing in a real database.
- **Works with:** [Migration manager](../database-workbench/migration-manager.md), [Database client](../database-workbench/database-client.md), [Diagram editor](../diagrams-and-wireframes/diagram-editor.md)

## How it is used in a pipeline

An agent proposes tables for a feature, a person edits the drawing, and the Migration manager writes the change.

**The step passes when** the schema is valid and has no unresolved warnings.

```yaml
- type: custom
  name: schema-designer
  exec: shopfloor tool schema-designer validate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [dbdiagram: introduction](https://docs.dbdiagram.io/)
- [DBML syntax](https://dbml.dbdiagram.io/docs/)

## Building notes for the Database workbench group

- **Possible building blocks:** pg, mysql2, DuckDB, PGlite, DBML, Monaco
- **Do not write from scratch:** Database engines and drivers
- **What Shopfloor adds:** Test a migration on a throwaway PGlite copy before it runs.
