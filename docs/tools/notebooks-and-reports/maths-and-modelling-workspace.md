# Maths and modelling workspace

Solves equations and simulates systems from block diagrams.

- **Group:** Notebooks and reports, Used by every field
- **Who uses it:** Engineers, scientists, students
- **Existing products:** MATLAB, Simulink, Mathcad
- **Status:** Selected, not built

## What it must do

- Solve and simplify equations with units.
- Build systems from linked blocks and run them over time.
- Design and test controllers.
- Fit a model to measurements.
- Create code or firmware from a finished model.

**It is finished when** a standard motor speed control example matches its published response.

## How it interacts with the system

- **Receives:** `dataset`, `waveform`, `text`
- **Produces:** `waveform`, `dataset`, `project-files`
- **Saves:** Models are text files in the project, with their units and assumptions.
- **Limits and approvals:** Generated control code is tested in simulation before a person allows real hardware.
- **Works with:** [Power electronics simulator](../circuit-lab/power-electronics-simulator.md), [Code notebook](../notebooks-and-reports/code-notebook.md), [Firmware workspace](../device-simulator/firmware-workspace.md)

## How it is used in a pipeline

A controller is tuned in the model, turned into firmware code, and tested on the Virtual circuit board.

**The step passes when** overshoot, settling time and error stay within their limits.

```yaml
- type: custom
  name: maths-and-modelling-workspace
  exec: shopfloor tool maths-and-modelling-workspace simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Simulink: create a simple model](https://www.mathworks.com/help/simulink/gs/create-a-simple-model.html)
- [Get started with Simulink](https://www.mathworks.com/help/simulink/getting-started-with-simulink.html)

## Building notes for the Notebooks and reports group

- **Possible building blocks:** Pyodide, marimo, Typst, KaTeX
- **Do not write from scratch:** Python and its scientific libraries
- **What Shopfloor adds:** Any tool's results open in a notebook and flow into a report.
