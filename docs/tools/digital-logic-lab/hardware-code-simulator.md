# Hardware code simulator

Simulates Verilog and VHDL designs and shows waveforms.

- **Group:** Digital logic lab, Electrical engineering
- **Who uses it:** Digital engineers, students
- **Existing products:** ModelSim, Questa, Verilator, GTKWave
- **Status:** Selected, not built

## What it must do

- Simulate Verilog and SystemVerilog, with VHDL where the engine allows.
- Show waveforms with search and markers.
- Run test benches and count coverage.
- Link a signal to its line of code.
- Compare two waveforms.

**It is finished when** a sample processor design runs its test bench with the same result as the engine's own command line.

## How it interacts with the system

- **Receives:** `logic-design`, `project-files`
- **Produces:** `waveform`, `test-run`
- **Saves:** Test benches are in the project. Waveform files are temporary unless saved.
- **Limits and approvals:** Simulation is safe to repeat. Long runs follow the project's time limit.
- **Works with:** [Logic designer](../digital-logic-lab/logic-designer.md), [FPGA builder](../digital-logic-lab/fpga-builder.md), [Signal and instrument viewer](../device-simulator/signal-and-instrument-viewer.md)

## How it is used in a pipeline

An agent edits a hardware block, the test bench runs, and the failing signal and time go back to the agent.

**The step passes when** all test bench checks pass and coverage stays above the limit.

```yaml
- type: custom
  name: hardware-code-simulator
  exec: shopfloor tool hardware-code-simulator simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Verilator: overview](https://verilator.org/guide/latest/overview.html)
- [GTKWave: sample waveform](https://gtkwave.github.io/gtkwave/quickstart/sample.html)

## Building notes for the Digital logic lab group

- **Possible building blocks:** Yosys, nextpnr, DigitalJS, WaveDrom, Verilator
- **Do not write from scratch:** Synthesis and routing (Yosys, nextpnr)
- **What Shopfloor adds:** Waveform checks act as pipeline gates.
