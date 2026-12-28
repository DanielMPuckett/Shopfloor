# Compliance evidence tracker

Matches security controls to proof for an audit.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Blue team, small business owners
- **Existing products:** Vanta, Drata
- **Status:** Selected, not built

## What it must do

- Hold lists of security controls the user imports or writes.
- Link each control to an owner, a check and its proof.
- Collect proof from pipeline runs automatically.
- Show missing or outdated proof.
- Export an audit folder with dates and hashes.

**It is finished when** an auditor can open the exported folder and trace each control to dated proof without Shopfloor.

## How it interacts with the system

- **Receives:** `evidence`, `finding`, `test-run`
- **Produces:** `document`, `task`
- **Saves:** Controls and proof links live in the project. Copies of proof are stored with their hash.
- **Limits and approvals:** Agents may attach proof. Marking a control as met needs a person.
- **Works with:** [Backup and recovery](../local-services/backup-and-recovery.md), [Vulnerability scanner](../code-and-dependency-security/vulnerability-scanner.md), [Report builder](../notebooks-and-reports/report-builder.md)

## How it is used in a pipeline

Each month a pipeline gathers scan results, backup tests and access reviews, attaches them to their controls, and opens tasks for the gaps.

**The step passes when** every required control has proof newer than its deadline.

```yaml
- type: custom
  name: compliance-evidence-tracker
  exec: shopfloor tool compliance-evidence-tracker check-evidence
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Vanta: SOC 2 requirements](https://www.vanta.com/collection/soc-2/soc-2-compliance-requirements)
- [Drata: SOC 2 automation](https://drata.com/learn/soc-2/automation)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
