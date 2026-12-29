# ADR-017: Pipelines that start without a person

**Status:** Accepted

## Context

An entry point in `shopfloor.yaml` could say `schedule` or `event`, but nothing started it. The file is shared with
everyone who has the project, and a pipeline runs commands on the computer it starts on.

## Decision

- **The file says when, the computer says whether.** The schedule or event, and the text of the task, are
  in `shopfloor.yaml`. Whether the start is turned on is in the project's own database
  (`automatic_starts`), so a project from someone else never starts anything by itself, and two people
  with the same project don't both run it unless both turn it on.
- **Only while Shopfloor is open.** There is no background service. A start that passes while the app is
  closed, has no window, or the computer sleeps is shown as missed, and a person runs it once or skips it.
  More than two minutes late counts as missed.
- **Each start makes its own task**, so its result is reviewed like any other. If the last start of the
  same entry point is still queued, no second one is added.
- **Clock changes:** a schedule keeps its time on the clock of its time zone. A time that is skipped in
  spring runs an hour later that day. A time that comes twice in autumn runs once.

- **Three events, all local:** a new commit on the branch that is checked out, a changed file (not one that
  git ignores, and not `shopfloor.yaml`), and a finished run of another pipeline. Changes within three
  seconds of each other are one event. What happens while Shopfloor is closed does not count.
- **A changed file is usually not committed yet**, and a run normally starts from the last commit. So this
  one run starts from a commit of the files as they are, on no branch of the project. Its work stays on a
  local branch, whatever the project's output setting is: nobody should find their unfinished work on
  GitHub.
- **No endless loops.** Each run remembers the automatic starts that led to it (`startChain`), also through
  handoffs, and none of them starts again when it finishes. A commit or a file doesn't say who made it, so
  a start that follows from changes during its own run three times in a row is held back and says so.

## Consequences

A start is off after cloning a project, and on each new computer. The code is in
`src/main/pipeline/automatic-starts.ts`, `src/main/pipeline/start-events.ts`, `src/shared/schedule.ts` and
`src/shared/automatic-start.ts`.
