# ADR-011: Pipelines are typed flowcharts

## Status

Accepted

## Context

The current pipeline model is a list of steps (`src/shared/pipeline-types.ts`). Users need
branches, loops, parallel work, handoffs between pipelines and work split into many items.

## Decision

- A pipeline is a flowchart of agent, command, decision, human and per-item nodes.
- A node accepts and produces one or more typed items, each "one" or "many". Connections that do
  not match are refused.
- Rules on a node decide what happens next: branches, loops with limits, fallbacks. Parallel
  branches join and wait for all. A step where two ways meet doesn't wait for a way the run didn't take.
- A pipeline can feed another, in any project, automatically unless a human stop is placed
  between them.
- Entry points are user-defined: manual, another pipeline, an event or a schedule.
- A **per-item node** starts a run of a chosen pipeline for each item, and can wait for them all.
- **Task order is data from the planner.** Whether dependencies are recorded follows from the
  planner's skills, rules, persona and prompt. The engine starts a dependent task only after the
  tasks it needs are merged, and runs independent tasks side by side.
- The builder assistant detects a one-item input fed by many items and recommends approaches.
- Each agent node chooses its own model.
- A project has a limit on runs at once; extra runs are queued. A run waiting on its own per-item
  runs must not use a slot, or it could block them.
- Two runs changing the same file raise a warning, with the option to pause one.

## Consequences

`shopfloor.yaml`, the visual builder and the runner all change. Existing pipelines need a
migration. ADR-003 (YAML and UI stay in step) still applies.
