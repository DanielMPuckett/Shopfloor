# Backup and recovery

Makes encrypted backups and tests that they restore.

- **Group:** Local services, IT
- **Who uses it:** IT staff, everyone
- **Existing products:** Veeam, Acronis, restic
- **Status:** Selected, not built

## What it must do

- Back up folders, databases and Shopfloor itself with encryption.
- Store copies on a disk, server or the user's own storage.
- Keep versions by rule.
- Restore one file or everything.
- Test restores automatically.

**It is finished when** a deleted project is restored fully on a second computer.

## How it interacts with the system

- **Receives:** `project-files`, `dataset`, `secret-ref`
- **Produces:** `evidence`, `log`
- **Saves:** Backups are encrypted before they leave the computer. The recovery key is shown to the user to keep safely.
- **Limits and approvals:** Restoring over existing files and deleting old backups both ask a person.
- **Works with:** [File and object storage](../local-services/file-and-object-storage.md), [Compliance evidence tracker](../code-and-dependency-security/compliance-evidence-tracker.md), [Server connection manager](../terminal-and-remote-access/server-connection-manager.md)

## How it is used in a pipeline

Every week the pipeline restores the newest backup into a run space, compares it and records the proof.

**The step passes when** the test restore matches the original by hash.

```yaml
- type: custom
  name: backup-and-recovery
  exec: shopfloor tool backup-and-recovery test-restore
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [restic: backing up](https://restic.readthedocs.io/en/stable/040_backup.html)
- [restic: restoring](https://restic.readthedocs.io/en/latest/050_restore.html)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
