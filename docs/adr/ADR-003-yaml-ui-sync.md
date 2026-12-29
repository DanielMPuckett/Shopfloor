# ADR-003: Bidirectional YAML ↔ Visual Builder Sync

## Status

Accepted

## Context

Shopfloor serves two distinct user types with different workflow preferences:

- **YAML-first developers** who prefer to define pipelines by editing `shopfloor.yaml` directly
  in their editor. They commit the file to source control, review diffs in PRs, and treat the
  file as the authoritative source.
- **GUI-first developers** who prefer to build pipelines using the visual drag-and-drop builder
  without touching YAML. They want the builder to be the authoritative source.

Both surfaces must stay live and accurate at all times. If the visual builder only reads
`shopfloor.yaml` on startup, a developer who edits the file while Shopfloor is open will
see stale state in the builder. If the builder writes a new YAML file on every save without
understanding the existing structure, it will destroy comments, formatting, and any fields
it does not know about.

The core conflict risk: a developer edits `shopfloor.yaml` in their editor while the builder
is open with unsaved changes. The last writer would silently overwrite the other's work.

Alternatives considered:

**Single source of truth (UI only)**: The builder is the only way to edit pipelines; the YAML
is generated output. Ruled out — experienced developers strongly prefer text-editable config
files that work with their existing tools (search, diff, version control).

**Single source of truth (YAML only)**: The builder is read-only; it only visualizes what is
in the YAML. Ruled out — a visual builder that cannot edit is not useful for GUI-first users.

**Two independent stores with explicit sync**: The builder has its own state and a "sync to
YAML" / "sync from YAML" button. Ruled out — adds friction and creates divergence states that
are hard to reason about.

## Decision

Shopfloor uses a **unified in-memory AST** as the single source of truth at runtime:

1. On project open, `shopfloor.yaml` is parsed into an in-memory AST using a
   **YAML comment-preserving round-trip parser** (the `yaml` npm library in round-trip mode).
   This mode preserves comments, blank lines, and key ordering so that subsequent writes
   back to disk do not destroy manual YAML formatting.

2. The **visual pipeline builder** reads from and writes to the in-memory AST. It never
   reads or writes the file directly.

3. Changes made in the builder **mutate the AST** and trigger a **debounced write** to
   `shopfloor.yaml` on disk (debounce: 500ms, configurable).

4. A **file watcher** monitors `shopfloor.yaml` for external changes. When a change is
   detected, the file is re-parsed and the AST is updated, which triggers a re-render
   of the builder.

5. **Conflict resolution**: the person chooses. If the file changes on disk while the builder has
   edits that aren't written yet, nothing more is written and a banner offers "Use disk" or "Keep
   mine". Either choice keeps everything else in the file as it is on disk. Shopfloor recognises
   its own writes by their content, so saving never causes a conflict. (Changed 2026-12-28; this
   used to say that the file always wins.)

## Consequences

- **Architectural complexity**: Keeping two representations (file + AST) in sync via a file
  watcher and debounced writes adds moving parts. Bugs in the sync path (missed events,
  race conditions on write) would cause data loss or stale UI state. This is a known risk
  and must be tested with integration tests that simulate concurrent edits.

- **Custom step types must be parseable**: The builder must render any step type that appears
  in the YAML, including custom steps it does not natively understand. Custom steps must
  declare a schema (name, exec, inputs, outputs) that the builder can render as a generic
  tile. Steps with unknown or malformed schemas are shown as opaque tiles with a raw YAML
  editor.

- **Malformed YAML disables the builder**: If `shopfloor.yaml` contains a syntax error,
  the round-trip parser will fail and the builder cannot render the pipeline. The UI shows
  a parse error with the line number and disables all builder interactions until the file
  is fixed. The file is never auto-corrected by Shopfloor.

- **Only what changed is written**: an edit in the builder changes those values in the document and
  leaves the rest, so comments, layout and fields Shopfloor doesn't know survive. A comment goes
  away only with the step it belongs to. One exception: a pipeline that shares parts through YAML
  anchors is written again as a whole, because one change could alter two places. (Changed
  2026-12-29; saving used to rewrite the whole pipeline.)
