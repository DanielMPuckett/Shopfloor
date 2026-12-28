# Whiteboard

Endless canvas for sketches, notes and planning.

- **Group:** Diagrams and wireframes, Software engineering
- **Who uses it:** Anyone working out an idea
- **Existing products:** Miro, FigJam, Excalidraw
- **Status:** Selected, not built

## What it must do

- Give an endless canvas with pen, shapes, sticky notes, text, images and connectors.
- Zoom and pan smoothly with several thousand objects.
- Group, lock, align and search objects.
- Turn selected notes into tasks or a diagram.
- Export the board or one area as PNG, SVG or text.

**It is finished when** a board with 5,000 objects still pans smoothly and selected notes become tasks with their text intact.

## How it interacts with the system

- **Receives:** `text`, `image`
- **Produces:** `diagram`, `image`, `task`
- **Saves:** Each board is one file in the project or, for private boards, in Shopfloor's own data folder.
- **Limits and approvals:** Agents may read a board they are given. Adding tasks waits for approval.
- **Works with:** [Diagram editor](../diagrams-and-wireframes/diagram-editor.md), [Notes and wiki](../documentation-studio/notes-and-wiki.md), [Work board and backlog](../project-and-product-planning/work-board-and-backlog.md)

## How it is used in a pipeline

After a planning session, a person sends the board to a pipeline. An agent groups the notes into proposed tasks and a person approves them.

**The step passes when** each proposed task points back to at least one note on the board.

```yaml
- type: custom
  name: whiteboard
  exec: shopfloor tool whiteboard export-notes
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Excalidraw: how to start](https://plus.excalidraw.com/how-to-start)
- [Miro: create a board](https://help.miro.com/hc/en-us/articles/360017571974-Create-a-Miro-board)

## Building notes for the Diagrams and wireframes group

- **Possible building blocks:** React Flow, Mermaid, Excalidraw, GrapesJS
- **Do not write from scratch:** Automatic graph layout (Graphviz)
- **What Shopfloor adds:** Turn a flowchart into a runnable pipeline, and a wireframe into tasks for an agent.
