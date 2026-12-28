# Migration manager

Compares schemas and tests each change on a throwaway copy first.

- **Group:** Database workbench, Software engineering
- **Who uses it:** Developers, DevOps engineers
- **Existing products:** Flyway, Liquibase, Redgate
- **Status:** Selected, not built

## What it must do

- Compare two schemas and write the change script.
- Test each change and its undo on a throwaway copy.
- Warn about data loss and long locks.
- Track what ran on each database.
- Read existing Flyway and Liquibase folders.

**It is finished when** a risky column removal is caught on the copy, and a safe change applies and reverses cleanly.

## How it interacts with the system

- **Receives:** `project-files`, `dataset`
- **Produces:** `project-files`, `test-run`, `finding`
- **Saves:** Change scripts are numbered files in the project. The database records which have run.
- **Limits and approvals:** Applying to anything other than a throwaway copy pauses for a person.
- **Works with:** [Schema designer](../database-workbench/schema-designer.md), [Database client](../database-workbench/database-client.md), [Test data generator](../qa-workspace/test-data-generator.md)

## How it is used in a pipeline

An agent writes a migration, the pipeline runs it forward and back on a copy with sample data, and a person approves the real run.

**The step passes when** the change applies, reverses and leaves the sample data correct.

```yaml
- type: custom
  name: migration-manager
  exec: shopfloor tool migration-manager test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Atlas: declarative and versioned migrations](https://atlasgo.io/concepts/declarative-vs-versioned)
- [Atlas: automatic migration planning](https://atlasgo.io/versioned/diff)

## Building notes for the Database workbench group

- **Possible building blocks:** pg, mysql2, DuckDB, PGlite, DBML, Monaco
- **Do not write from scratch:** Database engines and drivers
- **What Shopfloor adds:** Test a migration on a throwaway PGlite copy before it runs.
