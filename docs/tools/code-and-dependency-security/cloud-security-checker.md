# Cloud security checker

Finds unsafe settings in cloud accounts and infrastructure files.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Blue team, DevOps engineers
- **Existing products:** Wiz, Prisma Cloud, Checkov
- **Status:** Selected, not built

## What it must do

- Check infrastructure files before anything is created.
- Read settings from cloud accounts with read-only access.
- Compare them with published good-practice lists.
- Draw how a public address could reach private data.
- Give the exact file change that fixes a finding.

**It is finished when** a sample account and file with an open storage bucket are both flagged with the same finding.

## How it interacts with the system

- **Receives:** `infra-plan`, `project-files`, `secret-ref`
- **Produces:** `finding`, `diagram`
- **Saves:** Account access is a vault reference. Settings read from the account stay on this computer.
- **Limits and approvals:** Access is read-only. Connecting to a cloud account still needs a decision, because it is an exception to the rule that new tools use no outside service. Checking infrastructure files does not.
- **Works with:** [Infrastructure planner](../containers-and-infrastructure/infrastructure-planner.md), [Access path mapper](../identity-and-password-auditing/access-path-mapper.md), [Compliance evidence tracker](../code-and-dependency-security/compliance-evidence-tracker.md)

## How it is used in a pipeline

An infrastructure plan is checked before a person is asked to approve it, and the findings appear next to the plan.

**The step passes when** no new unsafe setting at or above the chosen severity.

```yaml
- type: custom
  name: cloud-security-checker
  exec: shopfloor tool cloud-security-checker check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [What is Checkov?](https://www.checkov.io/1.Welcome/What%20is%20Checkov.html)
- [Wiz: infrastructure code scanning](https://www.wiz.io/academy/application-security/iac-scanning)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
