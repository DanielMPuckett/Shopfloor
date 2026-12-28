# Interface designer

Designs screens with frames, automatic layout, components and variants.

- **Group:** Design studio, Design
- **Who uses it:** Designers, front-end developers
- **Existing products:** Figma, Sketch, Penpot, Adobe XD
- **Status:** Selected, not built

## What it must do

- Draw frames, shapes, text and vector paths on a fast canvas.
- Arrange content with automatic layout and size rules.
- Build components with variants and properties.
- Use shared colors, type and spacing values.
- Import Penpot and SVG files and export images and code.

**It is finished when** a 50-screen file stays smooth, and changing one component updates every copy.

## How it interacts with the system

- **Receives:** `design`, `image`, `text`
- **Produces:** `design`, `image`
- **Saves:** Designs are readable files in the project, with images stored beside them.
- **Limits and approvals:** Agents work on a copy of a design. A person accepts changes to the main file.
- **Works with:** [Design system manager](../design-studio/design-system-manager.md), [Prototype builder](../design-studio/prototype-builder.md), [Design handoff](../design-studio/design-handoff.md)

## How it is used in a pipeline

An agent drafts three versions of a screen from a brief. A person picks one, and the build pipeline starts from that design.

**The step passes when** the design uses only approved colors, type and components, and nothing overflows its frame.

```yaml
- type: custom
  name: interface-designer
  exec: shopfloor tool interface-designer check-design
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Figma: guide to auto layout](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout)
- [Figma: variants and component sets](https://help.figma.com/hc/en-us/articles/39636737843735-Components-collection-Variants-and-component-set-fundamentals)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
