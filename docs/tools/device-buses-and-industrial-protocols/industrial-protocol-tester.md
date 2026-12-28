# Industrial protocol tester

Talks to factory controllers and sensors.

- **Group:** Device buses and industrial protocols, Electrical engineering
- **Who uses it:** Automation engineers
- **Existing products:** Modbus Poll, Kepware, UaExpert
- **Status:** Selected, not built

## What it must do

- Read and write Modbus values and browse OPC UA servers.
- Name addresses and show units.
- Simulate a controller or sensor.
- Log values over time.
- Explain error replies.

**It is finished when** a simulated controller and the client exchange every supported value type correctly.

## How it interacts with the system

- **Receives:** `host`, `project-files`
- **Produces:** `dataset`, `log`, `service`
- **Saves:** Address lists are project files.
- **Limits and approvals:** Reading is the default. Each write to real equipment needs a person who has checked that it is safe.
- **Works with:** [Smart device message client](../device-buses-and-industrial-protocols/smart-device-message-client.md), [Maths and modelling workspace](../notebooks-and-reports/maths-and-modelling-workspace.md), [Network simulator](../network-lab-and-packet-analyzer/network-simulator.md)

## How it is used in a pipeline

Control software is tested against a simulated controller, including failures, before it meets a real one.

**The step passes when** each read value matches and each fault gives the expected reaction.

```yaml
- type: custom
  name: industrial-protocol-tester
  exec: shopfloor tool industrial-protocol-tester test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Modbus Poll user manual](https://www.modbustools.com/mbpoll-user-manual.html)
- [Modbus Slave user manual](https://modbustools.com/mbslave-user-manual.html)

## Building notes for the Device buses and industrial protocols group

- **Possible building blocks:** MQTT.js, Aedes, modbus-serial, cantools
- **Do not write from scratch:** Protocol libraries
- **What Shopfloor adds:** Bus messages can trigger pipelines.
