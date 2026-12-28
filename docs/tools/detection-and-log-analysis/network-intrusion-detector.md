# Network intrusion detector

Inspects network traffic for known attacks.

- **Group:** Detection and log analysis, Cyber security
- **Who uses it:** Blue team, network engineers
- **Existing products:** Suricata, Snort, Zeek
- **Status:** Selected, not built

## What it must do

- Watch a network card or read a saved capture.
- Use common open rule formats.
- Log connections, names and files seen.
- Link each alert to its packets.
- Tune noisy rules.

**It is finished when** a recorded attack raises the expected alerts and a normal recording raises none.

## How it interacts with the system

- **Receives:** `capture`, `host`
- **Produces:** `alert`, `log`, `capture`
- **Saves:** Alerts are kept longer than raw packets, with both limits set by the user.
- **Limits and approvals:** Watching live traffic needs system permission and only covers networks the user is allowed to monitor.
- **Works with:** [Packet analyzer](../network-lab-and-packet-analyzer/packet-analyzer.md), [Detection rule editor](../detection-and-log-analysis/detection-rule-editor.md), [Log search and security alerts](../detection-and-log-analysis/log-search-and-security-alerts.md)

## How it is used in a pipeline

A saved capture from an incident runs through the detector, and its alerts join the case timeline.

**The step passes when** expected alerts appear and no others above the chosen level.

```yaml
- type: custom
  name: network-intrusion-detector
  exec: shopfloor tool network-intrusion-detector inspect
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Suricata: quickstart](https://docs.suricata.io/en/latest/quickstart.html)
- [Suricata: rules format](https://docs.suricata.io/en/latest/rules/intro.html)

## Building notes for the Detection and log analysis group

- **Possible building blocks:** DuckDB, Vector, YARA-X, osquery
- **Do not write from scratch:** Pattern engines (YARA-X)
- **What Shopfloor adds:** Test a detection rule against recorded attacks, like a unit test.
