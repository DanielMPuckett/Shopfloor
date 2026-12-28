# ADR-013: `producedBy` tag is the signal for human- vs agent-produced work

## Status

Accepted

## Context

ADR-008 already establishes that a rule can be scoped to agent work, human work, or both, and
that the user chooses which. Milestone 1 built the `governanceScope` field and the authoring UI
for it, but nothing in the engine could actually tell, at rule-check time, whether the node it
was evaluating had just been driven by an agent or by the developer directly — `RecordedResult`
deliberately excludes any such claim ("cannot reference an agent's own claim about what it
did"), `wave_steps` has no actor column, and Milestone 1's manual-takeover stop gate only ever
either runs a node normally (still agent-produced) or skips it entirely (no work produced to
check at all). M3-03's investigation confirmed no existing signal could be reused or inferred,
and filed a question rather than inventing one (`.context/questions/2026-12-24T00-00-backend-to-pm.md`).

## Decision

Extend manual-takeover with a third resolution, alongside approve and reject-and-redirect:
"I'll do this node's work myself." Choosing it marks the run's `RecordedResult` with a new
field, `producedBy: 'agent' | 'human'`, defaulting to `'agent'` on every other path (normal
agent execution, approve, reject-and-redirect) so no existing caller or test fixture needs to
change. `runNode`'s rule-evaluation path filters `node.rules` down to `scopedRules` using
`rule.governanceScope === 'both' || rule.governanceScope === producedBy` before evaluating
judgment-call/branch/loop/fallback rules *and* before computing `specialEdgeIds` — the latter
matters because an out-of-scope rule's own special edge must stay excluded from the node's
default fan-out the same way the rule itself is excluded, or that edge becomes unreachable.

`producedBy` is optional rather than required on `RecordedResult` specifically to avoid a
no-value mass edit of every pre-existing test fixture; this is behaviorally identical to a
required field defaulting to `'agent'`, just cheaper to land.

## Consequences

`governanceScope` is now a real enforcement point, not an inert field: an `agent`-only rule
never blocks a manual-takeover-resolved node, and a `human`-only rule never blocks a normally
executed node. The only way to produce `human`-produced work today is through manual-takeover's
new resolution — there is no path for, e.g., a human editing a file directly outside the app to
be tagged as human-produced. That's an accepted gap, not an oversight: scoping it to
manual-takeover was the explicit developer decision for this milestone (see the question/answer
pair above), and widening it to other human-touch points is a future decision, not implied by
this one.

Later (issue #49): a person can also take over a step that is already running. The step is
interrupted, waits for them like any other takeover, and doesn't count as failed.
`wave_steps.done_by` is `person` for a step they did themselves.
