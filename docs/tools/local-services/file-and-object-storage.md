# File and object storage

Stores files with cloud-style access.

- **Group:** Local services, IT
- **Who uses it:** Developers, IT staff
- **Existing products:** Amazon S3, MinIO, SeaweedFS
- **Status:** Selected, not built

## What it must do

- Offer storage that works with S3 commands and libraries.
- Browse, upload and preview files.
- Set access, versions and keep-for rules.
- Make temporary links.
- Copy to and from other storage.

**It is finished when** an unchanged app written for S3 passes its tests against this storage.

## How it interacts with the system

- **Receives:** `project-files`, `dataset`
- **Produces:** `service`, `project-files`
- **Saves:** Files are in a local folder the user chooses, with a separate space for each run.
- **Limits and approvals:** Storage is private by default. Deleting a bucket with files asks a person.
- **Works with:** [Local cloud emulator](../containers-and-infrastructure/local-cloud-emulator.md), [Backup and recovery](../local-services/backup-and-recovery.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

Each run gets an empty bucket for its tests, and useful results are copied to a lasting one.

**The step passes when** uploaded files read back with the same hash.

```yaml
- type: custom
  name: file-and-object-storage
  exec: shopfloor tool file-and-object-storage check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Amazon S3: getting started](https://docs.aws.amazon.com/AmazonS3/latest/userguide/GetStartedWithS3.html)
- [Amazon S3: objects overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingObjects.html)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
