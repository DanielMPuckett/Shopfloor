# Disk and file examiner

Recovers and searches files from a copied disk.

- **Group:** Forensics, Cyber security
- **Who uses it:** Investigators, Blue team
- **Existing products:** EnCase Forensic, FTK, Autopsy
- **Status:** Selected, not built

## What it must do

- Open disk images read-only.
- Browse files, including deleted ones.
- Search names, contents and hashes.
- Read common browser, system and document traces.
- Mark items as evidence with notes.

**It is finished when** a public practice image gives the published answers, and its hash is unchanged afterwards.

## How it interacts with the system

- **Receives:** `evidence`, `binary`
- **Produces:** `evidence`, `dataset`, `finding`
- **Saves:** The original is never written to. Results are in the case record.
- **Limits and approvals:** Requires a case with a stated reason and right to examine the disk.
- **Works with:** [Timeline and case manager](../forensics/timeline-and-case-manager.md), [Memory examiner](../forensics/memory-examiner.md), [Malware analyzer](../reverse-engineering-and-malware-analysis/malware-analyzer.md)

## How it is used in a pipeline

The pipeline checks the image's hash, runs the standard searches and lists items for a person to review.

**The step passes when** the image's hash is the same before and after.

```yaml
- type: custom
  name: disk-and-file-examiner
  exec: shopfloor tool disk-and-file-examiner examine
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Autopsy: quick start guide](https://www.sleuthkit.org/autopsy/docs/user-docs/4.19.3/quick_start_guide.html)
- [Autopsy: timeline](https://sleuthkit.org/autopsy/docs/user-docs/4.23.0/timeline_page.html)

## Building notes for the Forensics group

- **Possible building blocks:** DuckDB, YARA-X, Plaso, Timesketch
- **Do not write from scratch:** Disk and memory format parsers
- **What Shopfloor adds:** The evidence trail is recorded by the pipeline engine.
