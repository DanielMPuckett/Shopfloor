# Password and secrets vault

Stores logins, keys and certificates and hands them to pipelines safely.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Everyone
- **Existing products:** 1Password, Bitwarden, KeePassXC, HashiCorp Vault
- **Status:** Being built. It works by itself and in pipelines. Its warnings, import and lesson come next

## What it must do

- Store logins, keys, certificates and notes encrypted on this computer.
- Unlock with a password or the system's own sign-in.
- Hand a secret to one pipeline step without writing it to disk.
- Warn about old, weak or reused passwords.
- Import from and export to common password managers.

**It is finished when** a pipeline step uses a secret that never appears in its log, its worktree or the model's messages.

## How it interacts with the system

- **Receives:** `text`
- **Produces:** `secret-ref`
- **Saves:** Secrets are encrypted, with the master key held in the system keychain. Projects store only reference names.
- **Limits and approvals:** Agents can use a secret by name but can never read it. First use in a new pipeline asks a person.
- **Works with:** [Secret scanner](../code-and-dependency-security/secret-scanner.md), [Encryption and certificate toolkit](../code-and-dependency-security/encryption-and-certificate-toolkit.md), [Server connection manager](../terminal-and-remote-access/server-connection-manager.md)

## How it is used in a pipeline

A deploy step asks for a named key. The vault gives it to that step alone and the log shows the name, not the value.

**The step passes when** every referenced name exists, and no secret value is found in the run's log.

```yaml
- type: custom
  name: password-and-secrets-vault
  exec: shopfloor tool password-and-secrets-vault check-refs
```

The deploy step before it names the secret. Its command gets the value in the variable on the left.

```yaml
- type: run-shell
  name: deploy
  command: ./deploy.sh
  secrets:
    DEPLOY_KEY: deploy-key
    DATABASE_USER: database/username
```

See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [1Password: secret references](https://developer.1password.com/docs/cli/secret-references/)
- [OpenBao: key and value secrets](https://openbao.org/docs/secrets/kv/kv-v2/)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
