# Signal quality checker

Predicts noise, delay and power problems on a board.

- **Group:** Circuit board designer, Electrical engineering
- **Who uses it:** Electrical engineers
- **Existing products:** HyperLynx, Ansys SIwave, Sigrity
- **Status:** Selected, not built

## What it must do

- Calculate track impedance from the board's layers.
- Predict reflections and interference between tracks.
- Check the voltage reaching each chip.
- Suggest changes to width, spacing or parts.
- Show problem areas on the board.

**It is finished when** calculated impedance matches published reference examples within 5 percent.

## How it interacts with the system

- **Receives:** `board`
- **Produces:** `finding`, `waveform`, `image`
- **Saves:** Layer materials and limits are project settings.
- **Limits and approvals:** These are early estimates. Very fast designs still need a specialist check, and the report says so.
- **Works with:** [Board layout editor](../circuit-board-designer/board-layout-editor.md), [Circuit simulator](../circuit-lab/circuit-simulator.md), [Antenna and filter designer](../wireless-and-radio/antenna-and-filter-designer.md)

## How it is used in a pipeline

Fast connections are checked after every layout change, and failing tracks go back to the layout step.

**The step passes when** impedance and voltage loss stay inside the limits for each named connection.

```yaml
- type: custom
  name: signal-quality-checker
  exec: shopfloor tool signal-quality-checker check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Altium: signal integrity analysis](https://www.altium.com/documentation/altium-designer/analyzing-pcb/si-analysis/si-analyzer-altium)
- [Altium: basics of signal integrity](https://resources.altium.com/p/basics-signal-integrity-analysis-your-pcb)

## Building notes for the Circuit board designer group

- **Possible building blocks:** tscircuit, its autorouter, three.js, Manifold
- **Do not write from scratch:** Geometry, autorouting
- **What Shopfloor adds:** Board, firmware and enclosure change together and are checked together.
