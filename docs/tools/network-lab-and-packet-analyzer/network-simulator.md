# Network simulator

Draws a network and runs it with virtual routers and computers.

- **Group:** Network lab and packet analyzer, IT
- **Who uses it:** Network engineers, students
- **Existing products:** Cisco Packet Tracer, GNS3, EVE-NG
- **Status:** Selected, not built

## What it must do

- Draw routers, switches, computers and links.
- Run them with containers or virtual machines.
- Add delay, loss and broken links.
- Save starting settings.
- Capture traffic on any link.

**It is finished when** a three-router network finds a new route when one link is cut.

## How it interacts with the system

- **Receives:** `diagram`, `project-files`
- **Produces:** `host`, `capture`, `diagram`
- **Saves:** The network is a text file in the project that also draws the picture.
- **Limits and approvals:** The lab is cut off from real networks unless a person connects it. Router images must be supplied by the user.
- **Works with:** [Packet analyzer](../network-lab-and-packet-analyzer/packet-analyzer.md), [Container manager](../containers-and-infrastructure/container-manager.md), [Address and device records](../network-lab-and-packet-analyzer/address-and-device-records.md)

## How it is used in a pipeline

A pipeline starts the network, applies a proposed router change, tests every route and removes it all.

**The step passes when** every required path works and every forbidden path is blocked.

```yaml
- type: custom
  name: network-simulator
  exec: shopfloor tool network-simulator test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GNS3: your first topology](https://docs.gns3.com/docs/getting-started/your-first-gns3-topology)
- [containerlab: quickstart](https://containerlab.dev/quickstart/)

## Building notes for the Network lab and packet analyzer group

- **Possible building blocks:** DuckDB, React Flow, net-snmp, Containerlab
- **Do not write from scratch:** Protocol decoders: Wireshark's cover thousands
- **What Shopfloor adds:** Draw a network, run it, and inspect its traffic on the same canvas.
