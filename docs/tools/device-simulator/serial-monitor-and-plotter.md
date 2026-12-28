# Serial monitor and plotter

Shows and graphs live data from a connected device.

- **Group:** Device simulator, Electrical engineering
- **Who uses it:** Embedded engineers, hobbyists
- **Existing products:** Arduino IDE, PuTTY, Serial Studio
- **Status:** Selected, not built

## What it must do

- Connect to serial, USB and network devices.
- Show text and raw bytes with times.
- Plot named values live.
- Send saved commands.
- Record a session and play it back.

**It is finished when** a device sending 1,000 readings a second is plotted for an hour with no lost values.

## How it interacts with the system

- **Receives:** `host`
- **Produces:** `log`, `dataset`, `waveform`
- **Saves:** Recordings are saved with the run or in the project when the user chooses.
- **Limits and approvals:** One program uses a port at a time. An agent must ask before taking a port a person has open.
- **Works with:** [Device flasher and debugger](../device-simulator/device-flasher-and-debugger.md), [Signal and instrument viewer](../device-simulator/signal-and-instrument-viewer.md), [Firmware workspace](../device-simulator/firmware-workspace.md)

## How it is used in a pipeline

The hardware test step sends commands to the board, records the replies and compares them with the expected ones.

**The step passes when** every expected message arrives in order and in time.

```yaml
- type: custom
  name: serial-monitor-and-plotter
  exec: shopfloor tool serial-monitor-and-plotter expect
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Arduino IDE: serial monitor](https://docs.arduino.cc/software/ide-v2/tutorials/ide-v2-serial-monitor/)
- [Serial Studio](https://serial-studio.com/)

## Building notes for the Device simulator group

- **Possible building blocks:** avr8js, rp2040js, Wokwi elements, SerialPort, esptool-js, probe-rs
- **Do not write from scratch:** Chip emulation cores, compilers
- **What Shopfloor adds:** Firmware runs against the simulated circuit in a pipeline before it touches hardware.
