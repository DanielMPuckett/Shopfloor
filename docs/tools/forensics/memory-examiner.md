# Memory examiner

Finds processes and hidden code in a memory capture.

- **Group:** Forensics, Cyber security
- **Who uses it:** Investigators, Blue team
- **Existing products:** Volatility, Magnet AXIOM
- **Status:** Selected, not built

## What it must do

- Open memory captures from Windows, Linux and macOS where supported.
- List processes, connections and loaded code.
- Find hidden or injected code.
- Pull out one process for study.
- Compare with a normal computer.

**It is finished when** a public practice capture gives the published answers.

## How it interacts with the system

- **Receives:** `evidence`, `binary`
- **Produces:** `evidence`, `finding`, `dataset`
- **Saves:** The capture stays unchanged and is linked to its case.
- **Limits and approvals:** Memory can hold passwords, so results are hidden from agents unless a person allows it.
- **Works with:** [Disk and file examiner](../forensics/disk-and-file-examiner.md), [Malware analyzer](../reverse-engineering-and-malware-analysis/malware-analyzer.md), [Timeline and case manager](../forensics/timeline-and-case-manager.md)

## How it is used in a pipeline

The pipeline runs the standard questions, compares the answers with a baseline and highlights what does not belong.

**The step passes when** the capture is recognized and every standard question was answered.

```yaml
- type: custom
  name: memory-examiner
  exec: shopfloor tool memory-examiner examine
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Volatility 3: basics](https://volatility3.readthedocs.io/en/latest/basics.html)
- [Volatility 3: Linux tutorial](https://volatility3.readthedocs.io/en/latest/getting-started-linux-tutorial.html)

## Building notes for the Forensics group

- **Possible building blocks:** DuckDB, YARA-X, Plaso, Timesketch
- **Do not write from scratch:** Disk and memory format parsers
- **What Shopfloor adds:** The evidence trail is recorded by the pipeline engine.
