# Timeline and case manager

Joins all evidence into one timeline with a record of who handled it.

- **Group:** Forensics, Cyber security
- **Who uses it:** Investigators, Blue team
- **Existing products:** Magnet AXIOM, Timesketch, Plaso
- **Status:** Selected, not built

## What it must do

- Keep a case with its reason, people and rules.
- Join file, memory, log and network events by time.
- Correct for clock differences.
- Record who touched each item and when.
- Export a report another expert can repeat.

**It is finished when** another person can follow the exported case and reach the same results.

## How it interacts with the system

- **Receives:** `evidence`, `log`, `alert`, `finding`
- **Produces:** `case`, `document`, `dataset`
- **Saves:** The case record can only be added to. Every entry has a time and a hash.
- **Limits and approvals:** Agents may add and sort. Conclusions are written or approved by a person.
- **Works with:** [Disk and file examiner](../forensics/disk-and-file-examiner.md), [Memory examiner](../forensics/memory-examiner.md), [Incident response playbooks](../detection-and-log-analysis/incident-response-playbooks.md)

## How it is used in a pipeline

Each examining step adds events to the timeline, and a person writes the conclusion.

**The step passes when** no evidence item is missing its hash, source or handling record.

```yaml
- type: custom
  name: timeline-and-case-manager
  exec: shopfloor tool timeline-and-case-manager verify-chain
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Timesketch: basic concepts](https://timesketch.org/guides/user/basic-concepts/)
- [Timesketch: search query guide](https://timesketch.org/guides/user/search-query-guide/)

## Building notes for the Forensics group

- **Possible building blocks:** DuckDB, YARA-X, Plaso, Timesketch
- **Do not write from scratch:** Disk and memory format parsers
- **What Shopfloor adds:** The evidence trail is recorded by the pipeline engine.
