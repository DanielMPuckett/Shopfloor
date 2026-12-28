# Code quality checker

Measures bugs, duplication and complexity against project rules.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers, QA testers
- **Existing products:** SonarQube, CodeClimate, ESLint
- **Status:** Selected, not built

## What it must do

- Run the project's linters and formatters in one place.
- Measure complexity, duplication and test coverage.
- Judge only new code when a project starts out messy.
- Show trends by file and by run.
- Turn any measurement into an enforced rule.

**It is finished when** a change that lowers quality fails, while the same old problems elsewhere do not block it.

## How it interacts with the system

- **Receives:** `project-files`, `pr`
- **Produces:** `finding`, `test-run`
- **Saves:** Limits are in the project's settings. History is in the project database.
- **Limits and approvals:** Agents cannot loosen a limit or add an ignore comment without approval.
- **Works with:** [Code editor](../code-workspace/code-editor.md), [Code security scanner](../code-and-dependency-security/code-security-scanner.md), [Test runner](../test-lab/test-runner.md)

## How it is used in a pipeline

After an agent finishes, the checker compares the change with the limits and sends back only the new problems.

**The step passes when** new code stays within the limits for errors, complexity, duplication and coverage.

```yaml
- type: custom
  name: code-quality-checker
  exec: shopfloor tool code-quality-checker check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [SonarQube: understanding quality gates](https://docs.sonarsource.com/sonarqube-community-build/quality-standards-administration/managing-quality-gates/introduction-to-quality-gates)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
