# Vehicle and machine bus analyzer

Reads and sends messages on CAN networks.

- **Group:** Device buses and industrial protocols, Electrical engineering
- **Who uses it:** Automotive and embedded engineers
- **Existing products:** Vector CANoe, SavvyCAN
- **Status:** Selected, not built

## What it must do

- Read CAN traffic from common adapters or files.
- Turn raw messages into named values with DBC files.
- Graph and filter signals.
- Send and replay on a test bench.
- Simulate missing units.

**It is finished when** a sample recording and DBC file give the same values as a second tool.

## How it interacts with the system

- **Receives:** `host`, `capture`, `project-files`
- **Produces:** `capture`, `dataset`, `waveform`
- **Saves:** Recordings and DBC files are in the project.
- **Limits and approvals:** Sending is off by default. Never send to a moving vehicle or running machine.
- **Works with:** [Firmware workspace](../device-simulator/firmware-workspace.md), [Signal and instrument viewer](../device-simulator/signal-and-instrument-viewer.md), [Industrial protocol tester](../device-buses-and-industrial-protocols/industrial-protocol-tester.md)

## How it is used in a pipeline

Firmware runs against recorded traffic, and the pipeline checks its replies before a bench test.

**The step passes when** every required message is sent on time with values in range.

```yaml
- type: custom
  name: vehicle-and-machine-bus-analyzer
  exec: shopfloor tool vehicle-and-machine-bus-analyzer check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [CSS Electronics: CAN bus explained](https://www.csselectronics.com/pages/can-bus-simple-intro-tutorial)
- [CSS Electronics: DBC files](https://www.csselectronics.com/pages/can-dbc-file-database-intro)
- [SavvyCAN guide](https://www.csselectronics.com/pages/can-bus-interface-savvycan)

## Building notes for the Device buses and industrial protocols group

- **Possible building blocks:** MQTT.js, Aedes, modbus-serial, cantools
- **Do not write from scratch:** Protocol libraries
- **What Shopfloor adds:** Bus messages can trigger pipelines.
