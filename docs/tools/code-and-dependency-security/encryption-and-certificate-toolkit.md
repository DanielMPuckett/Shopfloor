# Encryption and certificate toolkit

Creates keys and certificates, and encrypts, signs and checks files.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Developers, IT staff, security testers
- **Existing products:** OpenSSL, GnuPG, age, mkcert
- **Status:** Selected, not built

## What it must do

- Create key pairs, signing requests and a local certificate authority.
- Encrypt, decrypt, sign and verify files.
- Read a certificate and explain it in plain words.
- Warn before certificates expire.
- Refuse outdated methods unless the user reads the warning.

**It is finished when** a file encrypted here opens in a second standard tool, and a changed file fails its signature check.

## How it interacts with the system

- **Receives:** `project-files`, `binary`, `secret-ref`
- **Produces:** `evidence`, `project-files`
- **Saves:** Private keys go straight to the vault. Certificates may be saved in the project.
- **Limits and approvals:** Using a signing key asks a person unless the pipeline has standing approval for it.
- **Works with:** [Password and secrets vault](../code-and-dependency-security/password-and-secrets-vault.md), [App build and signing manager](../mobile-studio/app-build-and-signing-manager.md), [Local web server](../local-services/local-web-server.md)

## How it is used in a pipeline

A release pipeline signs each build, then a separate step verifies the signature on the finished files.

**The step passes when** all signatures verify and no certificate expires within the chosen number of days.

```yaml
- type: custom
  name: encryption-and-certificate-toolkit
  exec: shopfloor tool encryption-and-certificate-toolkit verify
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [step: create a certificate](https://smallstep.com/docs/step-cli/reference/certificate/create/)
- [OpenSSL: certificate requests](https://docs.openssl.org/3.5/man1/openssl-req/)
- [GnuPG manual](https://www.gnupg.org/documentation/manuals/gnupg26/gpg.1.html)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
