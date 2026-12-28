# Coverage map

Shows which known attack techniques you can detect.

- **Group:** Attack and defense exercises, Cyber security
- **Who uses it:** Blue team
- **Existing products:** ATT&CK Navigator, SafeBreach
- **Status:** Selected, not built

## What it must do

- Show the ATT&CK grid with what is detected, tested and missing.
- Link each cell to its rules and last test.
- Compare two dates.
- Focus on the techniques most used against a chosen sector.
- Import and export the Navigator format.

**It is finished when** each colored cell opens the rule and the test that prove it.

## How it interacts with the system

- **Receives:** `test-run`, `finding`, `project-files`
- **Produces:** `diagram`, `task`, `document`
- **Saves:** The map is calculated from rules and tests, so nobody colors it by hand.
- **Limits and approvals:** A cell counts as covered only after a passing test, not because a rule exists.
- **Works with:** [Attack simulator](../attack-and-defense-exercises/attack-simulator.md), [Detection rule editor](../detection-and-log-analysis/detection-rule-editor.md), [Compliance evidence tracker](../code-and-dependency-security/compliance-evidence-tracker.md)

## How it is used in a pipeline

After the weekly tests, the pipeline updates the map and opens tasks for techniques that are no longer detected.

**The step passes when** no technique that was detected before is missed now.

```yaml
- type: custom
  name: coverage-map
  exec: shopfloor tool coverage-map compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [ATT&CK Navigator](https://github.com/mitre-attack/attack-navigator)
- [DeTT&CT: how to use the framework](https://github.com/rabobank-cdc/DeTTECT/wiki/How-to-use-the-framework)

## Building notes for the Attack and defense exercises group

- **Possible building blocks:** MITRE ATT&CK data, Atomic Red Team
- **Do not write from scratch:** Attack test library (Atomic Red Team)
- **What Shopfloor adds:** Red actions and Blue alerts share one timeline.
