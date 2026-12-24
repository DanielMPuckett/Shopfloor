# ADR-012: Tools are versioned; skills, rules, prompts and personas are copied

## Status

Accepted

## Context

Projects share material, but improvements (human or automated) are specific to a project.

## Decision

- Tools are shared from the library at fixed versions.
- Skills, rules, prompts and personas are copied into a project. Editing the library never changes
  a project's copy; the project takes a new version by choice and can publish its changes back.
- Skills, prompts and personas each have an editor, saved in the library, with an AI assistant that
  drafts and reviews. Nothing it suggests is applied without approval, and the editor works with no
  model connected.
- Self-improvement proposes changes with evidence and applies them only after approval. It never
  edits locked rules.

## Consequences

Copies drift from the library by design, so the interface must show "changed here" and "newer
version available".
