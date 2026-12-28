# Antenna and filter designer

Calculates and simulates radio parts.

- **Group:** Wireless and radio, Electrical engineering
- **Who uses it:** Radio engineers
- **Existing products:** Ansys HFSS, Keysight ADS, COMSOL
- **Status:** Selected, not built

## What it must do

- Calculate common antennas, lines and filters from the wanted frequency.
- Show match and gain charts.
- Open measured S-parameter files.
- Compare a measurement with the design.
- Send the copper shape to the board editor.

**It is finished when** a standard patch antenna calculation agrees with a published example within 3 percent.

## How it interacts with the system

- **Receives:** `text`, `dataset`, `board`
- **Produces:** `board`, `waveform`, `document`
- **Saves:** Designs are saved as sizes and materials in the project.
- **Limits and approvals:** Transmitting needs its own legal check. This tool only designs and compares.
- **Works with:** [Board layout editor](../circuit-board-designer/board-layout-editor.md), [Radio signal viewer](../wireless-and-radio/radio-signal-viewer.md), [Signal quality checker](../circuit-board-designer/signal-quality-checker.md)

## How it is used in a pipeline

A new antenna is calculated, simulated, placed on the board and later compared with its measurement.

**The step passes when** the match at the working frequency is better than the limit.

```yaml
- type: custom
  name: antenna-and-filter-designer
  exec: shopfloor tool antenna-and-filter-designer simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [openEMS: simple patch antenna](https://docs.openems.de/en/stable/octave/Tutorials/Simple_Patch_Antenna.html)
- [MATLAB: patch antenna variations](https://www.mathworks.com/help/antenna/gs/design-variations-on-microstrip-patch-antenna-using-pcb-stack.html)

## Building notes for the Wireless and radio group

- **Possible building blocks:** scikit-rf
- **Do not write from scratch:** Signal processing, field solvers
- **What Shopfloor adds:** Shares waveform views with the Circuit lab.
