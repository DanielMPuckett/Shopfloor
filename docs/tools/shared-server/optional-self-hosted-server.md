# Optional self-hosted server

Keeps chosen tools running when your computer is off and lets others join. You host it.

- **Group:** Shared server, Used by every field
- **Who uses it:** Small teams, IT staff, DevOps engineers
- **Existing products:** GitLab self-managed, Mattermost, Nextcloud
- **Status:** Selected, not built

## What it must do

- Run chosen Shopfloor services on a computer the user controls.
- Keep schedules, checks and collectors working when the desktop is off.
- Let invited people sign in with roles.
- Install with one file, with or without Docker.
- Back up, update and return to the old version safely.

**It is finished when** a schedule runs with the desktop closed, its result appears when it reopens, and removing the server leaves the desktop app fully working.

## How it interacts with the system

- **Receives:** `project-files`, `service`, `secret-ref`
- **Produces:** `service`, `log`, `alert`
- **Saves:** Server data is on the user's machine in a documented format. The desktop app keeps its own local copy.
- **Limits and approvals:** Off by default and never required. It needs a change to ADR-010 and to the vision, which now say there is no server.
- **Works with:** [Uptime checks](../monitoring/uptime-checks.md), [Sign-in server](../local-services/sign-in-server.md), [Backup and recovery](../local-services/backup-and-recovery.md)

## How it is used in a pipeline

A pipeline is marked to run on the server. The desktop sends the approved version and shows the results like any other run.

**The step passes when** the server is reachable, up to date and has a recent tested backup.

```yaml
- type: custom
  name: optional-self-hosted-server
  exec: shopfloor tool optional-self-hosted-server health
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [n8n: webhooks behind a reverse proxy](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/configuration-examples/configure-webhook-urls-with-reverse-proxy)
- [Gitea: reverse proxies](https://docs.gitea.com/administration/reverse-proxies/)
