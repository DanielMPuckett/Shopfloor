# Design system manager

Keeps colors, type, spacing and components in one place, linked to code.

- **Group:** Design studio, Design
- **Who uses it:** Designers, front-end developers
- **Existing products:** Figma libraries, Storybook, zeroheight, Supernova
- **Status:** Selected, not built

## What it must do

- Define colors, type, spacing and motion as named values.
- Link each design component to its code component.
- Show every state of each component with usage notes.
- Create new components, from nothing or from a copy. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Find places that ignore the system.
- Export values for web, iOS and Android.

**It is finished when** changing one color value updates the design, the code and the component pages in one run.

## How it interacts with the system

- **Receives:** `design`, `project-files`
- **Produces:** `design`, `project-files`, `document`
- **Saves:** Named values are a standard text file in the project, so code and design read the same source.
- **Limits and approvals:** Agents may fix drift in code. Changing a shared value needs a person.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Visual comparison testing](../qa-workspace/visual-comparison-testing.md), [Accessibility checker](../design-studio/accessibility-checker.md)

## How it is used in a pipeline

When a value changes, a pipeline regenerates the platform files, takes screenshots of each component and asks a person to review the differences.

**The step passes when** design and code use the same values and no component is missing on either side.

```yaml
- type: custom
  name: design-system-manager
  exec: shopfloor tool design-system-manager check-drift
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Storybook: documenting a design system](https://storybook.js.org/blog/4-ways-to-document-your-design-system-with-storybook/)
- [zeroheight: what a design system includes](https://zeroheight.com/blog/what-does-a-design-system-include/)
- [Figma: build your design system](https://help.figma.com/hc/en-us/articles/14548865734679-Lesson-3-Build-your-design-system)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
