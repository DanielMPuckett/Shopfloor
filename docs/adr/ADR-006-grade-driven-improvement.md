# ADR-006: Grade-Driven Self-Improvement Loop

## Status

Accepted. Amended on 2026-12-23 by [ADR-012](ADR-012-library-copies.md): improvements are proposed
and applied only after approval.

## Context

AI coding agents are not static. The quality of their output depends on the system prompts,
skill files, and context they are given. Without a feedback mechanism, there is no way for
Shopfloor to learn from its own runs: a task that produced poor output will produce equally
poor output the next time it runs.

The challenge is that quality is multi-dimensional. A run might have excellent spec adherence
but poor test coverage, or high code quality but drift from the original requirements. A
single pass/fail gate is too coarse; different quality dimensions warrant different responses.

Alternatives considered:

**Human-only review**: The developer reviews every run and manually updates skill files when
they see quality problems. This works but does not scale — it creates a bottleneck, relies on
the developer noticing patterns across runs, and loses signal between sessions.

**Fixed improvement intervals**: Run the self-improvement agent after every N runs regardless
of quality. This wastes cycles on already-good runs and may trigger unnecessary rewrites.
Quality signal (the grade) is a more precise trigger than a fixed interval.

**Single-dimension grading**: Grade each run as pass or fail on a single criterion. Too coarse
— a run can fail on one dimension while excelling on others. Independent per-dimension actions
are more precise.

## Decision

Shopfloor implements a **grade-driven self-improvement loop** with the following design:

The **self-improvement agent** has read access to the full session transcript for every agent
that ran in a pipeline run. Transcripts are stored in SQLite and include the complete
conversation history (messages, tool calls, responses) for SDK/REST agents, and raw stdout
for PTY agents.

**Grading is multi-dimensional.** Each dimension is graded independently on a letter scale
(A through F). Dimensions are configured in `shopfloor.yaml`:

```yaml
improvement_loop:
  dimensions:
    - name: spec_adherence
      trigger_rewrite_below: C
      on_trigger: [rewrite_skill, retry_task]
    - name: code_quality
      trigger_rewrite_below: B
      on_trigger: [rewrite_skill]
    - name: test_coverage
      trigger_rewrite_below: C
      on_trigger: [notify_user]
  triggers:
    after_every: false
    every_n: 5
    schedule: null          # cron expression or null
    manual: true            # always available
  backoff:
    min_interval_minutes: 60
```

**Trigger actions** (each dimension specifies its own):
- `rewrite_skill`: the self-improvement agent proposes a better `.claude/skills/<dimension>/SKILL.md`.
  It is written once a person accepts it (ADR-012). From then on every AI step gets it, with any
  AI tool, before it is committed too.
- `retry_task`: the original task runs once more. Together with `rewrite_skill`, that waits until
  the better skill is accepted. A second try is always graded, and never starts a third by itself.
- `notify_user`: a notification is surfaced in the UI showing the grade and suggested action,
  leaving the decision to the developer.

**Trigger conditions** (when the improvement agent runs at all):
- `after_every`: run after every pipeline execution.
- `every_n`: run after every N pipeline executions.
- `schedule`: a cron expression that determines when the improvement agent runs.
- `manual`: the developer triggers the improvement agent from the UI at any time.
- `backoff.min_interval_minutes`: a minimum interval between automatic runs, regardless of
  which condition triggered them.

**Default configuration**: `manual: true` only. All dimensions are graded on every run, but
no automatic actions are triggered. The developer reviews grades in the UI and triggers
improvement manually.

**Rubric injection**: The grading dimensions configured in `shopfloor.yaml` are injected into
the self-improvement agent's system prompt at runtime. This means the agent's grading criteria
are always current with the project's configuration — no manual prompt editing required.

## Consequences

- **Skill files are source-controlled and developer-reviewed**: When the `rewrite_skill`
  action fires, the self-improvement agent writes changes to `.claude/skills/` files in the
  developer's project directory. These files are under version control. The changes are
  written to disk but **not automatically committed** — the developer must review the diff
  and commit the changes. This is intentional: skill rewrites are significant changes to
  agent behavior and deserve human review before they are locked in.

- **Improvement loop can itself produce poor output**: The self-improvement agent is itself
  an AI agent. Its rewrites may not always improve quality. Developers should review skill
  changes carefully. The `retry_task` action should be used with care in automatic trigger
  configurations, as a poor rewrite followed by an automatic retry can amplify the problem.

- **Grade history enables trend analysis**: Because grade history per run per dimension is
  stored in SQLite, the UI can show quality trends over time. This data is local and is not
  sent to any external service.

- **Custom dimensions**: Developers can add project-specific grading dimensions beyond the
  defaults. The self-improvement agent uses the dimension name and the full session transcript
  to grade each dimension — there is no built-in rubric that must be overridden.
