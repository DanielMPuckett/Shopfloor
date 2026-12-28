# Password strength auditor

Tests password strength on systems you are authorized to audit.

- **Group:** Identity and password auditing, Cyber security
- **Who uses it:** Red team, Blue team
- **Existing products:** hashcat, John the Ripper, Specops
- **Status:** Selected, not built

## What it must do

- Test password hashes the user is authorized to audit.
- Compare with local lists of leaked passwords.
- Report weak, shared and old passwords by group.
- Estimate how long a guess would take.
- Suggest a better policy.

**It is finished when** a test set with known weak passwords has them all counted, and no password is shown in the report.

## How it interacts with the system

- **Receives:** `case`, `dataset`
- **Produces:** `finding`, `document`, `task`
- **Saves:** Hashes are encrypted, used for one audit and then deleted with proof.
- **Limits and approvals:** Needs written permission on file. It works offline on supplied hashes and never tries live sign-ins.
- **Works with:** [Access path mapper](../identity-and-password-auditing/access-path-mapper.md), [Password and secrets vault](../code-and-dependency-security/password-and-secrets-vault.md), [Engagement manager](../security-engagement-workspace/engagement-manager.md)

## How it is used in a pipeline

After approval, the audit runs offline for a set time, and the affected users get a reset task.

**The step passes when** the share of weak passwords is below the limit.

```yaml
- type: custom
  name: password-strength-auditor
  exec: shopfloor tool password-strength-auditor audit
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [zxcvbn: password strength estimation](https://github.com/dropbox/zxcvbn)
- [Specops Password Auditor](https://specopssoft.com/product/specops-password-auditor/)

## Building notes for the Identity and password auditing group

- **Possible building blocks:** BloodHound CE, hashcat
- **Do not write from scratch:** Cracking kernels (hashcat)
- **What Shopfloor adds:** Each finding comes with the fix and a re-check.
