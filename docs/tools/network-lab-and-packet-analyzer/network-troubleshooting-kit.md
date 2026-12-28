# Network troubleshooting kit

Tests connections, routes, names and speed.

- **Group:** Network lab and packet analyzer, IT
- **Who uses it:** IT staff, network engineers
- **Existing products:** SolarWinds toolset, PingPlotter, iperf
- **Status:** Selected, not built

## What it must do

- Test ping, route, names, ports and certificates from one screen.
- Measure speed between two points.
- Watch a route over time.
- Look up address owners.
- Explain the likely cause in plain words.

**It is finished when** for five planted faults, the tool names the right cause each time.

## How it interacts with the system

- **Receives:** `host`, `text`
- **Produces:** `log`, `finding`, `metric`
- **Saves:** Test history is kept locally so today's result can be compared with a normal day.
- **Limits and approvals:** Tests are light. Heavier scans go through the discovery tool and its limits.
- **Works with:** [Uptime checks](../monitoring/uptime-checks.md), [Packet analyzer](../network-lab-and-packet-analyzer/packet-analyzer.md), [Network discovery scanner](../security-engagement-workspace/network-discovery-scanner.md)

## How it is used in a pipeline

An uptime alert starts the tests in order and adds the likely cause to the task.

**The step passes when** names resolve, the port answers and delay stays below the limit.

```yaml
- type: custom
  name: network-troubleshooting-kit
  exec: shopfloor tool network-troubleshooting-kit diagnose
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Cloudflare: gathering troubleshooting information](https://developers.cloudflare.com/support/troubleshooting/general-troubleshooting/gathering-information-for-troubleshooting-sites/)
- [Cloudflare: traceroutes](https://developers.cloudflare.com/magic-transit/analytics/traceroutes/)

## Building notes for the Network lab and packet analyzer group

- **Possible building blocks:** DuckDB, React Flow, net-snmp, Containerlab
- **Do not write from scratch:** Protocol decoders: Wireshark's cover thousands
- **What Shopfloor adds:** Draw a network, run it, and inspect its traffic on the same canvas.
