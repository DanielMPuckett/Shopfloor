# Factory file exporter

Creates and checks the files and parts list a factory needs.

- **Group:** Circuit board designer, Electrical engineering
- **Who uses it:** Electrical engineers, hobbyists
- **Existing products:** Altium Designer, CAM350, KiCad
- **Status:** Selected, not built

## What it must do

- Create Gerber, drill, placement and parts-list files.
- Show exactly what the factory will see.
- Compare the files with the board.
- Check them against a chosen factory's limits.
- Save one dated, unchangeable package.

**It is finished when** files from a sample board open correctly in a separate viewer and match the original.

## How it interacts with the system

- **Receives:** `board`, `circuit`
- **Produces:** `project-files`, `document`, `finding`
- **Saves:** Each package is stored with its hash and the design version.
- **Limits and approvals:** Shopfloor never places an order.
- **Works with:** [Board layout editor](../circuit-board-designer/board-layout-editor.md), [Enclosure designer](../circuit-board-designer/enclosure-designer.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md)

## How it is used in a pipeline

After approval of the layout, the pipeline creates the files, checks them and prepares the package for a person to order.

**The step passes when** files match the approved board and meet the factory's limits.

```yaml
- type: custom
  name: factory-file-exporter
  exec: shopfloor tool factory-file-exporter export
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Ucamco: official Gerber format site](https://www.ucamco.com/en/gerber)
- [JLCPCB: Gerber and drill files from KiCad 9](https://jlcpcb.com/help/article/how-to-generate-gerber-and-drill-files-in-kicad-9)

## Building notes for the Circuit board designer group

- **Possible building blocks:** tscircuit, its autorouter, three.js, Manifold
- **Do not write from scratch:** Geometry, autorouting
- **What Shopfloor adds:** Board, firmware and enclosure change together and are checked together.
