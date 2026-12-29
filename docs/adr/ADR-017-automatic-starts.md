# ADR-017: Pipelines that start without a person

**Status:** Accepted

## Context

An entry point in `shopfloor.yaml` could say `schedule`, but nothing started it. The file is shared with
everyone who has the project, and a pipeline runs commands on the computer it starts on.

## Decision

- **The file says when, the computer says whether.** `schedule`, `timeZone` and `task` are in
  `shopfloor.yaml`. Whether the start is turned on is in the project's own database
  (`automatic_starts`), so a project from someone else never starts anything by itself, and two people
  with the same project don't both run it unless both turn it on.
- **Only while Shopfloor is open.** There is no background service. A start that passes while the app is
  closed, has no window, or the computer sleeps is shown as missed, and a person runs it once or skips it.
  More than two minutes late counts as missed.
- **Each start makes its own task**, so its result is reviewed like any other. If the last start of the
  same entry point is still queued, no second one is added.
- **Clock changes:** a schedule keeps its time on the clock of its time zone. A time that is skipped in
  spring runs an hour later that day. A time that comes twice in autumn runs once.

## Consequences

A start is off after cloning a project, and on each new computer. The code is in
`src/main/pipeline/automatic-starts.ts` and `src/shared/schedule.ts`.
