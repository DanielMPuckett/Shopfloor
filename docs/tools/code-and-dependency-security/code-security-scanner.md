# Code security scanner

Finds risky patterns in your own code and explains the fix.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Developers, Blue team
- **Existing products:** Snyk Code, Veracode, Checkmarx, Semgrep, CodeQL
- **Status:** Selected, not built

## What it must do

- Search code for risky patterns in the main languages.
- Follow data from an input to a dangerous call.
- Let users write and test their own patterns.
- Explain the risk and show a safer version.
- Show only new findings on a change.

**It is finished when** a sample with an injection flaw is flagged with its path from input to query, and the fixed version is not.

## How it interacts with the system

- **Receives:** `project-files`, `pr`
- **Produces:** `finding`
- **Saves:** Patterns and accepted exceptions are project files. Findings join the shared list.
- **Limits and approvals:** Agents may fix findings but may not silence them. Exceptions need a person and a reason.
- **Works with:** [Secret scanner](../code-and-dependency-security/secret-scanner.md), [Code review](../code-workspace/code-review.md), [Web vulnerability scanner](../api-client-and-web-traffic-inspector/web-vulnerability-scanner.md)

## How it is used in a pipeline

An agent's change is scanned, findings return to the same agent, and the loop stops after three tries and asks a person.

**The step passes when** no new finding at or above the chosen severity.

```yaml
- type: custom
  name: code-security-scanner
  exec: shopfloor tool code-security-scanner scan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Semgrep: introduction](https://docs.semgrep.dev/introduction)
- [Semgrep: rule syntax](https://semgrep.dev/docs/writing-rules/rule-syntax)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
