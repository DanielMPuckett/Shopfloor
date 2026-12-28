# Device flasher and debugger

Loads firmware onto real boards and pauses it to inspect.

- **Group:** Device simulator, Electrical engineering
- **Who uses it:** Embedded engineers
- **Existing products:** SEGGER J-Link, OpenOCD, esptool
- **Status:** Selected, not built

## What it must do

- Detect connected boards and debug probes.
- Write, verify and erase firmware.
- Pause the chip and read memory, registers and variables.
- Read chip identity and protection settings.
- Recover a board that no longer starts.

**It is finished when** a supported board can be flashed, verified and paused on a chosen line on all three systems.

## How it interacts with the system

- **Receives:** `firmware`, `host`
- **Produces:** `log`, `evidence`, `test-run`
- **Saves:** Known boards are in the local list, with which build each one holds.
- **Limits and approvals:** Always pauses before writing to a real board. Permanent chip locks need typed confirmation.
- **Works with:** [Firmware workspace](../device-simulator/firmware-workspace.md), [Serial monitor and plotter](../device-simulator/serial-monitor-and-plotter.md), [Virtual circuit board](../device-simulator/virtual-circuit-board.md)

## How it is used in a pipeline

After the virtual test passes, the pipeline waits for a person to connect the board, flashes it and runs the hardware test.

**The step passes when** the firmware read back from the chip matches the build.

```yaml
- type: custom
  name: device-flasher-and-debugger
  exec: shopfloor tool device-flasher-and-debugger flash
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [probe-rs: debugger](https://probe.rs/docs/tools/debugger/)
- [OpenOCD: flash commands](https://openocd.org/doc/html/Flash-Commands.html)
- [J-Link user guide](https://kb.segger.com/UM08001_J-Link_/_J-Trace_User_Guide)

## Building notes for the Device simulator group

- **Possible building blocks:** avr8js, rp2040js, Wokwi elements, SerialPort, esptool-js, probe-rs
- **Do not write from scratch:** Chip emulation cores, compilers
- **What Shopfloor adds:** Firmware runs against the simulated circuit in a pipeline before it touches hardware.
