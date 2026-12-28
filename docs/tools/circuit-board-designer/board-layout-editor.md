# Board layout editor

Places parts and routes copper, with rule checks.

- **Group:** Circuit board designer, Electrical engineering
- **Who uses it:** Electrical engineers, hobbyists
- **Existing products:** Altium Designer, KiCad, Allegro, PADS
- **Status:** Selected, not built

## What it must do

- Place parts from the schematic and route copper on several layers.
- Check spacing, width and unconnected pins while drawing.
- Create and edit part footprints.
- Show the board in 3D.
- Offer automatic routing for simple boards.
- Import and export KiCad boards.

**It is finished when** a two-layer KiCad board imports, passes the same rule check and exports with matching factory files.

## How it interacts with the system

- **Receives:** `circuit`, `part`, `project-files`
- **Produces:** `board`, `part`, `image`, `model`
- **Saves:** Boards are text files beside their schematic.
- **Limits and approvals:** Agents work on a copy. A person approves the layout before factory files are made.
- **Works with:** [Schematic editor](../circuit-lab/schematic-editor.md), [Factory file exporter](../circuit-board-designer/factory-file-exporter.md), [Enclosure designer](../circuit-board-designer/enclosure-designer.md)

## How it is used in a pipeline

An agent places and routes a small board, the rule check runs, and a person reviews it in 3D.

**The step passes when** no rule errors, no missing connection, and the board matches the schematic.

```yaml
- type: custom
  name: board-layout-editor
  exec: shopfloor tool board-layout-editor check-rules
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [KiCad: PCB editor](https://docs.kicad.org/master/en/pcbnew/pcbnew.html)
- [Altium: laying out your PCB](https://www.altium.com/documentation/altium-designer/pcb)

## Building notes for the Circuit board designer group

- **Possible building blocks:** tscircuit, its autorouter, three.js, Manifold
- **Do not write from scratch:** Geometry, autorouting
- **What Shopfloor adds:** Board, firmware and enclosure change together and are checked together.
