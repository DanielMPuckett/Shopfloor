# Detection rule editor

Writes detection rules and tests them against recorded attacks.

- **Group:** Detection and log analysis, Cyber security
- **Who uses it:** Blue team
- **Existing products:** Sigma, YARA, Panther
- **Status:** Selected, not built

## What it must do

- Write rules in the open Sigma and YARA formats.
- Start a rule from nothing or from a copy of a built-in one. See [parts and other things users make](../how-tools-work.md#parts-and-other-things-users-make).
- Explain a rule in plain words.
- Test it against stored attack and normal samples.
- Convert it for other systems.
- Track versions and false alarms.

**It is finished when** a rule catches its attack sample and stays silent on a day of normal logs.

## How it interacts with the system

- **Receives:** `text`, `log`, `dataset`, `binary`
- **Produces:** `project-files`, `test-run`
- **Saves:** Rules and their samples are project files, reviewed like code.
- **Limits and approvals:** New rules start in watch-only mode until a person turns them on.
- **Works with:** [Log search and security alerts](../detection-and-log-analysis/log-search-and-security-alerts.md), [Attack simulator](../attack-and-defense-exercises/attack-simulator.md), [Coverage map](../attack-and-defense-exercises/coverage-map.md)

## How it is used in a pipeline

The Attack simulator produces logs, an agent drafts a rule, and tests decide whether it is good enough.

**The step passes when** all attack samples match and false alarms stay below the limit.

```yaml
- type: custom
  name: detection-rule-editor
  exec: shopfloor tool detection-rule-editor test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Sigma: getting started](https://sigmahq.io/docs/guide/getting-started.html)
- [Sigma: rules](https://sigmahq.io/docs/basics/rules.html)
- [YARA documentation](https://yara.readthedocs.io/en/stable/)

## Building notes for the Detection and log analysis group

- **Possible building blocks:** DuckDB, Vector, YARA-X, osquery
- **Do not write from scratch:** Pattern engines (YARA-X)
- **What Shopfloor adds:** Test a detection rule against recorded attacks, like a unit test.
