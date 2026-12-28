# Secret scanner

Finds passwords and keys left in code and its history.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Developers, Blue team
- **Existing products:** Gitleaks, TruffleHog, GitHub secret scanning
- **Status:** Selected, not built

## What it must do

- Search files, Git history and build output for keys, passwords and tokens.
- Check custom patterns as well as built-in ones.
- Show the file, commit and line with the value hidden.
- Mark a result as a false alarm with a reason.
- Explain how to replace a leaked key.

**It is finished when** a key planted in an old commit is found, and its full value never appears on screen or in a log.

## How it interacts with the system

- **Receives:** `project-files`, `pr`
- **Produces:** `finding`
- **Saves:** Results and accepted false alarms are saved in the project, without the secret itself.
- **Limits and approvals:** Agents never see the matched value. Removing a secret from history needs a person.
- **Works with:** [Password and secrets vault](../code-and-dependency-security/password-and-secrets-vault.md), [Code security scanner](../code-and-dependency-security/code-security-scanner.md), [Git client](../code-workspace/git-client.md)

## How it is used in a pipeline

The scan runs before every commit an agent makes. A hit blocks the commit and tells the agent to move the value to the vault.

**The step passes when** no new secret is found in the changed files.

```yaml
- type: custom
  name: secret-scanner
  exec: shopfloor tool secret-scanner scan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GitHub: about secret scanning](https://docs.github.com/code-security/secret-scanning/about-secret-scanning)
- [GitHub: push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
