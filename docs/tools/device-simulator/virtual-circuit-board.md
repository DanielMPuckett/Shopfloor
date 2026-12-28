# Virtual circuit board

Runs firmware on a simulated board with sensors, screens and motors.

- **Group:** Device simulator, Electrical engineering
- **Who uses it:** Embedded engineers, hobbyists, students
- **Existing products:** Wokwi, Proteus, Tinkercad Circuits
- **Status:** Selected, not built

## What it must do

- Wire a board to sensors, screens, buttons and motors.
- Run real firmware files for common boards.
- Change sensor values while it runs.
- Watch pins and serial output.
- Let users build their own parts.

**It is finished when** an Arduino sketch that blinks a light and reads a button behaves the same here and on a real board.

## How it interacts with the system

- **Receives:** `firmware`, `circuit`, `part`
- **Produces:** `test-run`, `waveform`, `log`, `part`
- **Saves:** The wiring and scripted sensor values are project files.
- **Limits and approvals:** Simulated timing is close but not exact. The report says when a real-board test is still needed.
- **Works with:** [Firmware workspace](../device-simulator/firmware-workspace.md), [Circuit simulator](../circuit-lab/circuit-simulator.md), [Serial monitor and plotter](../device-simulator/serial-monitor-and-plotter.md)

## How it is used in a pipeline

The pipeline builds the firmware, runs it on the virtual board, changes the temperature reading and checks that the fan starts.

**The step passes when** the expected pin changes and serial messages happen in time.

```yaml
- type: custom
  name: virtual-circuit-board
  exec: shopfloor tool virtual-circuit-board simulate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Wokwi documentation](https://docs.wokwi.com/)
- [Wokwi: getting started in VS Code](https://docs.wokwi.com/vscode/getting-started)
- [Wokwi: custom chips](https://docs.wokwi.com/chips-api/getting-started)

## Building notes for the Device simulator group

- **Possible building blocks:** avr8js, rp2040js, Wokwi elements, SerialPort, esptool-js, probe-rs
- **Do not write from scratch:** Chip emulation cores, compilers
- **What Shopfloor adds:** Firmware runs against the simulated circuit in a pipeline before it touches hardware.
