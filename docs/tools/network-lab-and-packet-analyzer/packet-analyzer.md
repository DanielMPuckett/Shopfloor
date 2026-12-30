# Packet analyzer

Captures and decodes network traffic.

- **Group:** Network lab and packet analyzer, IT
- **Who uses it:** Network engineers, Red team, Blue team
- **Existing products:** Wireshark, tcpdump
- **Status:** Being built. The lesson follows.

## What it must do

- Capture from a network card or open saved files.
- Decode the most common protocols.
- Filter with simple words or expert expressions.
- Follow one conversation.
- Show delays, repeats and errors.

**It is finished when** a sample capture shows the same conversations and errors as Wireshark for the supported protocols.

## How it interacts with the system

- **Receives:** `capture`, `host`
- **Produces:** `capture`, `evidence`, `dataset`
- **Saves:** Captures are local files. Large ones are indexed so filters stay quick.
- **Limits and approvals:** Live capture needs system permission and a network the user may monitor. See [ADR-026](../../adr/ADR-026-recording-network-traffic.md).
- **Works with:** [Network intrusion detector](../detection-and-log-analysis/network-intrusion-detector.md), [Web traffic inspector](../api-client-and-web-traffic-inspector/web-traffic-inspector.md), [Network troubleshooting kit](../network-lab-and-packet-analyzer/network-troubleshooting-kit.md)

## How it is used in a pipeline

When a connection test fails, the pipeline records a short capture and an agent explains where it broke.

**The step passes when** no unexpected address, repeated send or failed handshake in the capture.

```yaml
- type: custom
  name: packet-analyzer
  exec: shopfloor tool packet-analyzer analyze --expect=192.168.1.0/24 --repeats=3
```

See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Wireshark user's guide](https://www.wireshark.org/docs/wsug_html/)
- [Wireshark: filtering packets](https://www.wireshark.org/docs/wsug_html_chunked/ChWorkDisplayFilterSection.html)

## Building notes for the Network lab and packet analyzer group

- **Possible building blocks:** DuckDB, React Flow, net-snmp, Containerlab
- **Do not write from scratch:** Protocol decoders: Wireshark's cover thousands
- **What Shopfloor adds:** Draw a network, run it, and inspect its traffic on the same canvas.
