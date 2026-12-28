# Smart device message client

Sends and watches messages between connected devices.

- **Group:** Device buses and industrial protocols, Electrical engineering
- **Who uses it:** Embedded engineers, hobbyists
- **Existing products:** MQTT Explorer, HiveMQ
- **Status:** Selected, not built

## What it must do

- Connect to MQTT brokers and run a local one.
- Browse topics as a tree.
- Send and schedule messages.
- Graph values.
- Record and replay device traffic.

**It is finished when** 100 simulated devices send for an hour, and the recording replays in the same order.

## How it interacts with the system

- **Receives:** `service`, `text`, `secret-ref`
- **Produces:** `dataset`, `log`, `service`
- **Saves:** Connections are local and recordings can be saved in the project.
- **Limits and approvals:** Sending to a real device asks first, because it may move or switch something.
- **Works with:** [Virtual circuit board](../device-simulator/virtual-circuit-board.md), [Serial monitor and plotter](../device-simulator/serial-monitor-and-plotter.md), [Industrial protocol tester](../device-buses-and-industrial-protocols/industrial-protocol-tester.md)

## How it is used in a pipeline

The Virtual circuit board sends sensor messages, and the pipeline checks that the server reacts correctly.

**The step passes when** each expected message arrives with the right content and in time.

```yaml
- type: custom
  name: smart-device-message-client
  exec: shopfloor tool smart-device-message-client expect
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [HiveMQ: MQTT tutorial](https://www.hivemq.com/blog/how-to-get-started-with-mqtt/)
- [MQTTX: get started](https://mqttx.app/docs/get-started)

## Building notes for the Device buses and industrial protocols group

- **Possible building blocks:** MQTT.js, Aedes, modbus-serial, cantools
- **Do not write from scratch:** Protocol libraries
- **What Shopfloor adds:** Bus messages can trigger pipelines.
