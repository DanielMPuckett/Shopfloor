# Log search and security alerts

Collects logs, searches them and raises alerts.

- **Group:** Detection and log analysis, Cyber security
- **Who uses it:** Blue team, IT staff
- **Existing products:** Splunk, Microsoft Sentinel, Elastic Security, Wazuh
- **Status:** Selected, not built

## What it must do

- Read logs from files, Windows, Linux, macOS and common apps.
- Search months of logs quickly on one computer.
- Turn a search into an alert.
- Join events by user, host and time.
- Show an attack as a timeline.

**It is finished when** 50 million log lines can be searched in seconds, and a test attack raises one clear alert.

## How it interacts with the system

- **Receives:** `log`, `host`
- **Produces:** `alert`, `dataset`, `finding`
- **Saves:** Logs are compressed in a local store with a size limit and keep-for period.
- **Limits and approvals:** Logs can hold personal data, so agents see only the fields the user allows.
- **Works with:** [Detection rule editor](../detection-and-log-analysis/detection-rule-editor.md), [Endpoint monitor](../detection-and-log-analysis/endpoint-monitor.md), [Incident response playbooks](../detection-and-log-analysis/incident-response-playbooks.md)

## How it is used in a pipeline

A new alert starts a pipeline that gathers related events, writes a short summary and asks a person to decide.

**The step passes when** the search finishes and returns no unexplained match.

```yaml
- type: custom
  name: log-search-and-security-alerts
  exec: shopfloor tool log-search-and-security-alerts search
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Elastic Security: get started with SIEM](https://www.elastic.co/docs/solutions/security/get-started/get-started-detect-with-siem)
- [Elastic: manage detection alerts](https://www.elastic.co/docs/solutions/security/detect-and-alert/manage-detection-alerts)

## Building notes for the Detection and log analysis group

- **Possible building blocks:** DuckDB, Vector, YARA-X, osquery
- **Do not write from scratch:** Pattern engines (YARA-X)
- **What Shopfloor adds:** Test a detection rule against recorded attacks, like a unit test.
