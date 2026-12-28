# Signal and instrument viewer

Reads scopes, meters and logic analyzers and decodes signals.

- **Group:** Device simulator, Electrical engineering
- **Who uses it:** Electrical engineers, test engineers
- **Existing products:** LabVIEW, Saleae Logic, PulseView
- **Status:** Selected, not built

## What it must do

- Connect to scopes, meters and logic analyzers that follow common standards.
- Show analog and digital signals together.
- Decode I2C, SPI, UART and CAN.
- Measure time, voltage and frequency.
- Automate a measurement sequence.

**It is finished when** a recorded I2C exchange is decoded the same way as in a second program.

## How it interacts with the system

- **Receives:** `host`, `waveform`
- **Produces:** `waveform`, `dataset`, `evidence`
- **Saves:** Captures are kept with instrument name, settings and date so a measurement can be trusted later.
- **Limits and approvals:** Turning on a power supply or changing its output always asks a person.
- **Works with:** [Circuit simulator](../circuit-lab/circuit-simulator.md), [Serial monitor and plotter](../device-simulator/serial-monitor-and-plotter.md), [Hardware code simulator](../digital-logic-lab/hardware-code-simulator.md)

## How it is used in a pipeline

The pipeline runs a test board, measures its output with the scope and compares it with the simulated curve.

**The step passes when** each measurement is within its limits.

```yaml
- type: custom
  name: signal-and-instrument-viewer
  exec: shopfloor tool signal-and-instrument-viewer measure
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [sigrok: getting started with a logic analyzer](https://sigrok.org/wiki/Getting_started_with_a_logic_analyzer)
- [PulseView manual](https://sigrok.org/doc/pulseview/0.4.1/manual.html)
- [Saleae: protocol analyzers](https://support.saleae.com/user-guide/using-logic/using-protocol-analyzers)

## Building notes for the Device simulator group

- **Possible building blocks:** avr8js, rp2040js, Wokwi elements, SerialPort, esptool-js, probe-rs
- **Do not write from scratch:** Chip emulation cores, compilers
- **What Shopfloor adds:** Firmware runs against the simulated circuit in a pipeline before it touches hardware.
