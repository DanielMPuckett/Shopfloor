# Schematic editor

Draws circuits from a parts library and checks the wiring.

- **Group:** Circuit lab, Electrical engineering
- **Who uses it:** Electrical engineers, hobbyists, students
- **Existing products:** Altium Designer, OrCAD, KiCad, EasyEDA
- **Status:** Built

## What it must do

- Place parts from a searchable library and wire them.
- Support several sheets, buses, labels and repeated blocks.
- Check for unconnected pins, clashing outputs and missing power.
- Create new parts: name, value, symbol and pins, from nothing, from a copy or from a KiCad file. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Check a new part before it is saved, for example for two pins with the same number.
- Import and export KiCad schematics and netlists.

**It is finished when** a KiCad example project imports, passes the same wiring check, and exports with the same connections. A part made here can be placed, wired and checked like a built-in one.

## How it interacts with the system

- **Receives:** `project-files`, `text`, `part`, `circuit`
- **Produces:** `circuit`, `part`, `finding`, `image`, `document`, `project-files`
- **Saves:** Schematics and part libraries are text files in the project.
- **Limits and approvals:** Agents may edit schematics in a worktree. Ordering parts is never automatic.
- **Works with:** [Circuit simulator](../circuit-lab/circuit-simulator.md), [Board layout editor](../circuit-board-designer/board-layout-editor.md), [Virtual circuit board](../device-simulator/virtual-circuit-board.md)

## How it is used in a pipeline

An agent proposes a sensor circuit, the wiring check runs, the Circuit simulator tests it, and a person reviews the drawing.

**The step passes when** the wiring check reports no errors.

```yaml
- type: custom
  name: schematic-editor
  exec: shopfloor tool schematic-editor check-wiring
```

The command also has `import-kicad` and `export`. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [KiCad schematic editor](https://docs.kicad.org/10.0/en/eeschema/eeschema.html)
- [Getting started in KiCad](https://docs.kicad.org/10.0/en/getting_started_in_kicad/getting_started_in_kicad.html)

## Building notes for the Circuit lab group

- **Possible building blocks:** React Flow or tscircuit, EEcircuit engine (ngspice), uPlot
- **Do not write from scratch:** The circuit solver (ngspice)
- **What Shopfloor adds:** Circuit limits become pipeline checks, such as "output stays within 3.2-3.4 V".
