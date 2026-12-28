# Diagram editor

Draws flowcharts, sequence, database and architecture diagrams by hand or from text.

- **Group:** Diagrams and wireframes, Software engineering
- **Who uses it:** Developers, IT staff, students
- **Existing products:** Lucidchart, Microsoft Visio, draw.io, Mermaid
- **Status:** Selected, not built

## What it must do

- Draw flowcharts, sequence, entity-relationship and architecture diagrams by dragging shapes.
- Keep a text version (Mermaid) and the drawing in step, so either can be edited.
- Route connectors automatically and tidy the layout on request.
- Link a shape to a file, task, pipeline or another diagram.
- Create new shapes and keep them in a library. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Import draw.io files and export SVG, PNG and Mermaid.

**It is finished when** a diagram drawn by hand, saved as text and reopened looks the same, and an imported draw.io file keeps its shapes and links.

## How it interacts with the system

- **Receives:** `text`, `project-files`
- **Produces:** `diagram`, `image`
- **Saves:** Diagrams are text files in the project, so Git shows what changed.
- **Limits and approvals:** Agents may create and edit diagrams in the run's worktree without asking.
- **Works with:** [Wireframe builder](../diagrams-and-wireframes/wireframe-builder.md), [Schema designer](../database-workbench/schema-designer.md), [Documentation site builder](../documentation-studio/documentation-site-builder.md)

## How it is used in a pipeline

When a pull request changes the database schema, an agent redraws the entity-relationship diagram, the tool checks it, and the picture is added to the review.

**The step passes when** every shape and link in the diagram parses, and each linked file still exists.

```yaml
- type: custom
  name: diagram-editor
  exec: shopfloor tool diagram-editor validate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Mermaid flowchart syntax](https://mermaid.js.org/syntax/flowchart.html)
- [Mermaid diagram examples](https://mermaid.js.org/syntax/all-examples)
- [Lucidchart: how to make a flowchart](https://lucidchart.com/pages/how-to-make-a-flowchart)

## Building notes for the Diagrams and wireframes group

- **Possible building blocks:** React Flow, Mermaid, Excalidraw, GrapesJS
- **Do not write from scratch:** Automatic graph layout (Graphviz)
- **What Shopfloor adds:** Turn a flowchart into a runnable pipeline, and a wireframe into tasks for an agent.
