# Firmware workspace

Writes, builds and manages code for microcontrollers.

- **Group:** Device simulator, Electrical engineering
- **Who uses it:** Embedded engineers, hobbyists
- **Existing products:** Arduino IDE, PlatformIO, Keil MDK, IAR
- **Status:** Selected, not built

## What it must do

- Create projects for common microcontroller boards.
- Find and pin libraries.
- Build and show memory use.
- Keep separate settings for each board.
- Import Arduino and PlatformIO projects.

**It is finished when** an imported Arduino project builds for two boards and the files match those from the original tools.

## How it interacts with the system

- **Receives:** `project-files`, `text`
- **Produces:** `firmware`, `log`
- **Saves:** Code and board settings are in the project. Compilers are shared local downloads.
- **Limits and approvals:** Compilers install only from the project's list. Flashing is a separate, approved step.
- **Works with:** [Virtual circuit board](../device-simulator/virtual-circuit-board.md), [Device flasher and debugger](../device-simulator/device-flasher-and-debugger.md), [Code editor](../code-workspace/code-editor.md)

## How it is used in a pipeline

An agent changes the firmware, the build runs for every supported board, and memory use is compared with the limit.

**The step passes when** all boards build without errors and stay below their memory limits.

```yaml
- type: custom
  name: firmware-workspace
  exec: shopfloor tool firmware-workspace build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [PlatformIO quick start](https://docs.platformio.org/en/latest/core/quickstart.html)
- [Arduino CLI: getting started](https://docs.arduino.cc/arduino-cli/getting-started)

## Building notes for the Device simulator group

- **Possible building blocks:** avr8js, rp2040js, Wokwi elements, SerialPort, esptool-js, probe-rs
- **Do not write from scratch:** Chip emulation cores, compilers
- **What Shopfloor adds:** Firmware runs against the simulated circuit in a pipeline before it touches hardware.
