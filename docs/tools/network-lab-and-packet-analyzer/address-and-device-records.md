# Address and device records

Keeps a list of networks, addresses and equipment.

- **Group:** Network lab and packet analyzer, IT
- **Who uses it:** Network engineers, IT staff
- **Existing products:** NetBox, Infoblox
- **Status:** Selected, not built

## What it must do

- Record networks, addresses, devices, racks and cables.
- Suggest the next free address.
- Show conflicts and unused ranges.
- Draw the network from the records.
- Compare the records with a real scan.

**It is finished when** a scan of a lab network shows exactly which records are wrong.

## How it interacts with the system

- **Receives:** `host`, `dataset`
- **Produces:** `host`, `diagram`, `finding`
- **Saves:** Records are in the local database and can be exported to CSV.
- **Limits and approvals:** Agents suggest corrections. A person accepts them.
- **Works with:** [Asset inventory](../service-desk-and-device-management/asset-inventory.md), [Network discovery scanner](../security-engagement-workspace/network-discovery-scanner.md), [Network simulator](../network-lab-and-packet-analyzer/network-simulator.md)

## How it is used in a pipeline

A weekly scan is compared with the records and a person accepts or corrects each difference.

**The step passes when** no conflicting address and no unknown device.

```yaml
- type: custom
  name: address-and-device-records
  exec: shopfloor tool address-and-device-records compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [NetBox: introduction](https://netboxlabs.com/docs/netbox/introduction/)
- [NetBox: IP address management](https://netboxlabs.com/docs/netbox/features/ipam/)

## Building notes for the Network lab and packet analyzer group

- **Possible building blocks:** DuckDB, React Flow, net-snmp, Containerlab
- **Do not write from scratch:** Protocol decoders: Wireshark's cover thousands
- **What Shopfloor adds:** Draw a network, run it, and inspect its traffic on the same canvas.
