# ADR-014: Tutor-agent conduct is governed by the same Rule engine, not a parallel mechanism

## Status

Accepted

## Context

Milestone 6 introduced a learner-facing tutor agent that can act inside a lesson's sandbox (run
code, edit scratch files, demonstrate concepts) rather than only chat. That capability needs a
permission boundary: what the tutor is and isn't allowed to do, authored per course (and
optionally per lesson). The PM's initial framing (grill notes §9, superseded) proposed a single
named-level "depth dial" controlling both lesson verbosity and tutor autonomy — simple, but
rejected during UX review as too coarse to express real authoring intent (an author may want a
very verbose lesson with a tightly restricted tutor, or the reverse).

ADR-008 already established a general `Rule` model for pipelines: locked/overridable/
recommended tiers, a `governanceScope` (agent/human/both), and an enforcement engine that
refuses locked actions outright and requires a recorded reason for overridable ones. The
question was whether tutor governance should reuse that model and engine, or be a new, parallel
rules mechanism purpose-built for tutor conduct.

## Decision

- Tutor conduct is authored as real `Rule` records, reusing the exact same tier model
  (locked/overridable/recommended) and enforcement engine pipelines already use — applied to a
  lesson's tutor-agent instead of a pipeline node. Not a new, parallel rules system.
- `governanceScope` (agent/human/both) is **dropped** for tutor rules: that concept describes
  two distinct actors a pipeline rule can bind (an agent vs. the human running the pipeline), and
  a tutor rule only ever has one actor (the tutor itself), so the field doesn't apply.
- Scope mirrors how pipeline rules already work: a course sets one tutor rules file that applies
  to every lesson by default; an individual lesson may override it. A lesson-level override is a
  **full replace**, not a layered restriction — the course default is not a floor the override
  can only tighten, and an author can loosen as well as restrict at the lesson level. (The PM's
  recommended safer "layer on top, tighten-only" model was explicitly rejected — see Milestone 6
  grill notes §23.)
- One guardrail sits outside this rules file entirely and is not author-editable at any tier or
  scope: the tutor is unconditionally blocked from writing directly into the file(s) a lesson's
  own code-task acceptance check grades. This is enforced structurally
  (`checkTutorFileWrite` in `tutor-rules-service.ts` never reads `effectiveRules` or consults any
  tier) — no configured rule, locked or otherwise, can loosen it. It protects exercise integrity
  and is not something the system negotiates per-course.
- The tutor is strictly reactive — it never initiates, only acts in response to a learner's ask.
  This is a hard behavioral invariant enforced structurally (every tutor-action function requires
  a `TutorInvocationContext` that can only be constructed from a non-empty learner ask), not
  something expressible or overridable in the rules file.
- When a locked rule blocks the tutor, it explains why and then acts within what it IS allowed to
  do — a refusal-then-redirect pair, both recorded in the lesson activity feed — rather than a
  bare refusal banner.

## Consequences

Reusing the existing engine means tutor governance inherits ADR-008's guarantees (and its stated
limits — the engine still only guarantees order/gates/checks, not an agent's behavior *inside* an
allowed action) for free, and course authors who already understand pipeline rules transfer that
understanding directly. The cost is that two authoring surfaces (pipeline rules and tutor rules)
now both depend on one shared `Rule`/tier/enforcement core, so a future change to that core's
semantics must be checked against both consumers, not just pipelines. The full-replace
lesson-override semantics (rather than layered/tighten-only) mean an author can accidentally
loosen a lesson's tutor conduct relative to the course default; this was a deliberate, informed
tradeoff (full authoring flexibility over an automatic safety floor), not an oversight — the one
guardrail that must never loosen (the graded-file write block) was carved out as a separate,
hardcoded, non-author-editable check specifically because the rules file itself doesn't guarantee
that property.
