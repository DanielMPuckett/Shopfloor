# FPGA builder

Turns a hardware design into a file for a programmable chip.

- **Group:** Digital logic lab, Electrical engineering
- **Who uses it:** Digital engineers
- **Existing products:** AMD Vivado, Intel Quartus Prime, Yosys
- **Status:** Selected, not built

## What it must do

- Turn hardware code into a chip file for supported open tool families.
- Assign pins and clocks.
- Show space used and the slowest path.
- Program a connected board.
- Say clearly which chips need the maker's own software.

**It is finished when** a blinking-light design runs on a supported Lattice board.

## How it interacts with the system

- **Receives:** `logic-design`, `host`
- **Produces:** `firmware`, `log`, `test-run`
- **Saves:** Pin and clock settings are in the project. Build results are linked to the run.
- **Limits and approvals:** Programming a real board always pauses for a person.
- **Works with:** [Hardware code simulator](../digital-logic-lab/hardware-code-simulator.md), [Device flasher and debugger](../device-simulator/device-flasher-and-debugger.md), [Logic designer](../digital-logic-lab/logic-designer.md)

## How it is used in a pipeline

After simulation passes, the pipeline builds the chip file and checks speed and space before asking to program the board.

**The step passes when** the design fits the chip and meets its clock speed.

```yaml
- type: custom
  name: fpga-builder
  exec: shopfloor tool fpga-builder build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Yosys: synthesis starter](https://yosyshq.readthedocs.io/projects/yosys/en/latest/getting_started/example_synth.html)
- [nextpnr](https://github.com/YosysHQ/nextpnr)

## Building notes for the Digital logic lab group

- **Possible building blocks:** Yosys, nextpnr, DigitalJS, WaveDrom, Verilator
- **Do not write from scratch:** Synthesis and routing (Yosys, nextpnr)
- **What Shopfloor adds:** Waveform checks act as pipeline gates.
