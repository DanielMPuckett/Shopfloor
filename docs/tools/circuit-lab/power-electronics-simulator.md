# Power electronics simulator

Simulates converters, motor drives and heat losses.

- **Group:** Circuit lab, Electrical engineering
- **Who uses it:** Power electronics engineers
- **Existing products:** PLECS, SIMetrix, PSIM
- **Status:** Selected, not built

## What it must do

- Simulate switching converters, rectifiers and motor drives quickly.
- Combine the power circuit with its control loop.
- Estimate switching and conduction losses from part data.
- Model heat sinks and temperature rise.
- Plot efficiency across load and input voltage.

**It is finished when** a published buck converter design reproduces its expected ripple and efficiency within the stated tolerance.

## How it interacts with the system

- **Receives:** `circuit`
- **Produces:** `waveform`, `test-run`
- **Saves:** Loss tables and thermal models are saved with the part library.
- **Limits and approvals:** Results are estimates. The report states the models used so an engineer can judge them.
- **Works with:** [Circuit simulator](../circuit-lab/circuit-simulator.md), [Schematic editor](../circuit-lab/schematic-editor.md), [Maths and modelling workspace](../notebooks-and-reports/maths-and-modelling-workspace.md)

## How it is used in a pipeline

A pipeline tests a charger design across its full input range and reports the worst temperature and efficiency.

**The step passes when** efficiency, ripple and part temperature all stay inside their limits.

```yaml
- type: custom
  name: power-electronics-simulator
  exec: shopfloor tool power-electronics-simulator simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [PLECS videos](https://www.plexim.com/support/videos)
- [PLECS: thermal simulation of a buck converter](https://www.plexim.com/content/thermal-simulation-buck-converter)

## Building notes for the Circuit lab group

- **Possible building blocks:** React Flow or tscircuit, EEcircuit engine (ngspice), uPlot
- **Do not write from scratch:** The circuit solver (ngspice)
- **What Shopfloor adds:** Circuit limits become pipeline checks, such as "output stays within 3.2-3.4 V".
