# Findings and report writer

Turns findings into a clear report with severity, proof and fixes.

- **Group:** Security engagement workspace, Cyber security
- **Who uses it:** Red team, consultants
- **Existing products:** PlexTrac, Dradis, SysReptor
- **Status:** Selected, not built

## What it must do

- Keep reusable descriptions of common weaknesses.
- Score severity with CVSS and explain the business effect.
- Attach proof with sensitive parts hidden.
- Build a report from the user's own template.
- Track each fix and retest.

**It is finished when** a report with ten findings exports to PDF and Word with correct numbering and no hidden data left inside.

## How it interacts with the system

- **Receives:** `finding`, `evidence`, `case`
- **Produces:** `document`, `task`
- **Saves:** Findings are in the engagement record. Templates are in the shared library.
- **Limits and approvals:** Reports are never sent automatically.
- **Works with:** [Engagement manager](../security-engagement-workspace/engagement-manager.md), [Exploit validation](../security-engagement-workspace/exploit-validation.md), [Report builder](../notebooks-and-reports/report-builder.md)

## How it is used in a pipeline

An agent drafts each finding from its proof, a second step checks every claim against that proof, and a person signs off.

**The step passes when** every finding has proof, severity and a fix.

```yaml
- type: custom
  name: findings-and-report-writer
  exec: shopfloor tool findings-and-report-writer check-report
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [SysReptor: finding templates](https://docs.sysreptor.com/finding-templates/overview)
- [Dradis: what goes in a report](https://dradis.com/academy/industry/infosec-101/writing-a-security-report.html)

## Building notes for the Security engagement workspace group

- **Possible building blocks:** naabu, httpx, Nuclei, SecLists, Cytoscape.js, Typst
- **Do not write from scratch:** Exploit code
- **What Shopfloor adds:** Authorized targets become a locked rule, so a step cannot run outside the engagement.
