# Chip layout workspace

Designs a chip from logic to factory layout with open factory data.

- **Group:** Chip design, Electrical engineering
- **Who uses it:** Chip designers, students
- **Existing products:** Cadence Virtuoso, Synopsys Design Compiler, OpenROAD
- **Status:** Selected, not built

## What it must do

- Take Verilog to a chip layout with open tools.
- Show the layout by layer.
- Check spacing and match with the logic.
- Report area, speed and power.
- Support open factory data only at first.

**It is finished when** a small sample design finishes the whole flow with no rule errors.

## How it interacts with the system

- **Receives:** `logic-design`, `project-files`
- **Produces:** `project-files`, `finding`, `image`
- **Saves:** Settings are in the project. Factory data is a shared local download.
- **Limits and approvals:** Needs a strong computer and hours of time. Sending a chip to a factory is outside the tool.
- **Works with:** [Hardware code simulator](../digital-logic-lab/hardware-code-simulator.md), [FPGA builder](../digital-logic-lab/fpga-builder.md), [Logic designer](../digital-logic-lab/logic-designer.md)

## How it is used in a pipeline

Verilog that passed simulation runs through the flow overnight, and the summary shows what limits its speed.

**The step passes when** no spacing errors, the layout matches the logic, and the speed is met.

```yaml
- type: custom
  name: chip-layout-workspace
  exec: shopfloor tool chip-layout-workspace build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OpenLane: newcomers](https://openlane2.readthedocs.io/en/latest/getting_started/newcomers/index.html)
- [OpenROAD documentation](https://openroad.readthedocs.io/en/latest/)

## Building notes for the Chip design group

- **Possible building blocks:** OpenROAD, gdsfactory
- **Do not write from scratch:** The whole layout flow (OpenROAD)
- **What Shopfloor adds:** Extends the Digital logic lab.
