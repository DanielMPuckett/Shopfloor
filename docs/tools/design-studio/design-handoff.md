# Design handoff

Shows measurements, assets and code for a finished design.

- **Group:** Design studio, Design
- **Who uses it:** Designers, front-end developers
- **Existing products:** Figma, Zeplin
- **Status:** Selected, not built

## What it must do

- Show sizes, spacing, colors and text for any element.
- Give code that uses the project's own components.
- Export images at the needed sizes.
- Mark a screen as ready and list what changed since.
- Keep questions and answers on the element.

**It is finished when** a developer or agent can build a screen from the handoff with no measuring by eye.

## How it interacts with the system

- **Receives:** `design`
- **Produces:** `design`, `text`, `project-files`
- **Saves:** The ready mark and notes are saved in the design file, with the exact version handed over.
- **Limits and approvals:** Only a person marks a design as ready.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Design system manager](../design-studio/design-system-manager.md), [Visual comparison testing](../qa-workspace/visual-comparison-testing.md)

## How it is used in a pipeline

Marking a screen as ready starts the build pipeline, which receives the measurements, assets and matching components.

**The step passes when** the design is marked ready, and every element maps to a component or has a note.

```yaml
- type: custom
  name: design-handoff
  exec: shopfloor tool design-handoff package
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Figma: guide to inspecting](https://help.figma.com/hc/en-us/articles/22012921621015-Guide-to-inspecting)
- [Figma: compare changes](https://help.figma.com/hc/en-us/articles/15023193382935-Compare-changes-in-Dev-Mode)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
