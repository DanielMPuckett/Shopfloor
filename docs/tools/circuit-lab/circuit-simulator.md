# Circuit simulator

Runs a schematic and shows voltages and currents over time and frequency.

- **Group:** Circuit lab, Electrical engineering
- **Who uses it:** Electrical engineers, students
- **Existing products:** LTspice, PSpice, Multisim, ngspice
- **Status:** Selected, not built

## What it must do

- Run operating point, DC sweep, AC and time simulations.
- Accept standard SPICE part models, and let users add a model to their own parts.
- Show voltage and current by clicking on the schematic.
- Sweep values and run tolerance tests.
- Compare a result with limits or an earlier run.

**It is finished when** a resistor-capacitor circuit matches the calculated answer within 0.1 percent, and published example circuits match a reference simulator.

## How it interacts with the system

- **Receives:** `circuit`, `part`
- **Produces:** `waveform`, `test-run`
- **Saves:** Simulation settings and limits are saved beside the schematic. Large results stay in the local data folder.
- **Limits and approvals:** Agents may run simulations. Changing a limit needs a person.
- **Works with:** [Schematic editor](../circuit-lab/schematic-editor.md), [Power electronics simulator](../circuit-lab/power-electronics-simulator.md), [Signal and instrument viewer](../device-simulator/signal-and-instrument-viewer.md)

## How it is used in a pipeline

When a schematic changes, the pipeline simulates it at low, normal and high temperature, and returns any failing curve to the agent.

**The step passes when** every measured value stays inside its limits, such as an output between 3.2 and 3.4 volts.

```yaml
- type: custom
  name: circuit-simulator
  exec: shopfloor tool circuit-simulator simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [ngspice manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml)
- [LTspice](https://www.analog.com/en/resources/design-tools-and-calculators/ltspice-simulator.html)
- [KiCad with ngspice tutorial](https://ngspice.sourceforge.io/ngspice-eeschema.html)

## Building notes for the Circuit lab group

- **Possible building blocks:** React Flow or tscircuit, EEcircuit engine (ngspice), uPlot
- **Do not write from scratch:** The circuit solver (ngspice)
- **What Shopfloor adds:** Circuit limits become pipeline checks, such as "output stays within 3.2-3.4 V".
