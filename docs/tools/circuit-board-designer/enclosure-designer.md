# Enclosure designer

Models a 3D case that fits the board.

- **Group:** Circuit board designer, Electrical engineering
- **Who uses it:** Electrical engineers, product designers
- **Existing products:** SolidWorks, Fusion, FreeCAD
- **Status:** Selected, not built

## What it must do

- Start a case from the board's outline, holes and connectors.
- Change it by editing sizes.
- Check that parts do not collide.
- Add screw posts, clips and air holes.
- Export STL, 3MF and STEP.

**It is finished when** a case for a sample board prints and fits without editing the model in another program.

## How it interacts with the system

- **Receives:** `board`, `text`
- **Produces:** `project-files`, `image`, `finding`
- **Saves:** The case is saved as a list of sizes and steps, linked to the board version.
- **Limits and approvals:** Agents may change sizes. Starting a print is a person's action.
- **Works with:** [Board layout editor](../circuit-board-designer/board-layout-editor.md), [Factory file exporter](../circuit-board-designer/factory-file-exporter.md), [Schematic editor](../circuit-lab/schematic-editor.md)

## How it is used in a pipeline

When a connector moves on the board, the pipeline rebuilds the case and checks the fit again.

**The step passes when** no part collides and every wall is at least the minimum thickness.

```yaml
- type: custom
  name: enclosure-designer
  exec: shopfloor tool enclosure-designer check-fit
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [FreeCAD: basic part design tutorial](https://wiki.freecad.org/Basic_Part_Design_Tutorial)
- [FreeCAD: tutorials](https://wiki.freecad.org/Tutorials)

## Building notes for the Circuit board designer group

- **Possible building blocks:** tscircuit, its autorouter, three.js, Manifold
- **Do not write from scratch:** Geometry, autorouting
- **What Shopfloor adds:** Board, firmware and enclosure change together and are checked together.
