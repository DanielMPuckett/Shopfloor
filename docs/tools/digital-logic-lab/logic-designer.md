# Logic designer

Builds circuits from gates and shows them working.

- **Group:** Digital logic lab, Electrical engineering
- **Who uses it:** Students, digital engineers
- **Existing products:** Logisim, Digital
- **Status:** Selected, not built

## What it must do

- Place gates, flip-flops and memory, and create new blocks.
- Switch inputs and see signals flow.
- Make truth tables and simplify logic.
- Step the clock or run at speed.
- Turn a drawing into Verilog.

**It is finished when** a drawn four-bit counter counts correctly, and its generated Verilog passes the same test.

## How it interacts with the system

- **Receives:** `logic-design`, `text`
- **Produces:** `logic-design`, `image`, `test-run`
- **Saves:** Drawings are text files in the project.
- **Limits and approvals:** Agents may draw and test freely, because nothing here touches hardware.
- **Works with:** [Hardware code simulator](../digital-logic-lab/hardware-code-simulator.md), [FPGA builder](../digital-logic-lab/fpga-builder.md), [Schematic editor](../circuit-lab/schematic-editor.md)

## How it is used in a pipeline

A student or agent builds a circuit, and the pipeline compares its truth table with the expected one.

**The step passes when** outputs match the expected table for every listed input.

```yaml
- type: custom
  name: logic-designer
  exec: shopfloor tool logic-designer verify
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Logisim beginner's tutorial](https://cburch.com/logisim/docs/2.5.0/en/guide/tutorial/index.html)

## Building notes for the Digital logic lab group

- **Possible building blocks:** Yosys, nextpnr, DigitalJS, WaveDrom, Verilator
- **Do not write from scratch:** Synthesis and routing (Yosys, nextpnr)
- **What Shopfloor adds:** Waveform checks act as pipeline gates.
