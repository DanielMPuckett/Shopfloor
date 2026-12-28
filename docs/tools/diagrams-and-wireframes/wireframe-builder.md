# Wireframe builder

Lays out screens from ready-made parts and links them into a click-through.

- **Group:** Diagrams and wireframes, Software engineering
- **Who uses it:** Developers, designers, product owners
- **Existing products:** Balsamiq, Figma, Axure RP
- **Status:** Selected, not built

## What it must do

- Lay out screens from ready-made buttons, forms, lists and menus.
- Create new screen parts, from nothing or from a group already drawn. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Offer phone, tablet and desktop frames.
- Link elements to other screens and play the result as a click-through.
- Attach notes and acceptance rules to an element.
- Send a screen to the Interface designer or to an agent as a build request.

**It is finished when** a five-screen flow can be drawn, clicked through and exported without leaving Shopfloor.

## How it interacts with the system

- **Receives:** `text`, `diagram`
- **Produces:** `design`, `image`, `task`
- **Saves:** Wireframes are saved as design files in the project.
- **Limits and approvals:** Agents may draft wireframes. Replacing one a person drew needs approval.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Prototype builder](../design-studio/prototype-builder.md), [Test recorder](../qa-workspace/test-recorder.md)

## How it is used in a pipeline

A wireframe starts a pipeline. An agent builds the screens, the browser tests follow the same links, and a person compares the two side by side.

**The step passes when** no link points to a missing screen, and every screen can be reached from the first one.

```yaml
- type: custom
  name: wireframe-builder
  exec: shopfloor tool wireframe-builder check-links
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Balsamiq: rapid wireframing course](https://balsamiq.com/learn/learning-tracks/rapid-wireframing/)
- [Balsamiq: linking screens](https://balsamiq.com/learn/courses/rapid-wireframing/linking-screens/)

## Building notes for the Diagrams and wireframes group

- **Possible building blocks:** React Flow, Mermaid, Excalidraw, GrapesJS
- **Do not write from scratch:** Automatic graph layout (Graphviz)
- **What Shopfloor adds:** Turn a flowchart into a runnable pipeline, and a wireframe into tasks for an agent.
