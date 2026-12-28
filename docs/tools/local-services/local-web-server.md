# Local web server

Serves sites with secure addresses and routing.

- **Group:** Local services, IT
- **Who uses it:** Developers, IT staff
- **Existing products:** nginx, Caddy, XAMPP
- **Status:** Selected, not built

## What it must do

- Serve a folder or pass requests to apps.
- Give each project a local name with a trusted certificate.
- Set redirects, headers and rules.
- Show live requests.
- Export the settings for a real server.

**It is finished when** two projects run at once on their own secure local names.

## How it interacts with the system

- **Receives:** `project-files`, `app-build`
- **Produces:** `service`, `log`
- **Saves:** Settings are in the project. Ports come from Shopfloor's own port list.
- **Limits and approvals:** Listens on this computer only. Opening it to the network asks a person.
- **Works with:** [Container manager](../containers-and-infrastructure/container-manager.md), [Visual website builder](../design-studio/visual-website-builder.md), [Encryption and certificate toolkit](../code-and-dependency-security/encryption-and-certificate-toolkit.md)

## How it is used in a pipeline

The pipeline starts the built site behind the local server, so tests see the same headers as in production.

**The step passes when** every listed address returns the expected status and headers.

```yaml
- type: custom
  name: local-web-server
  exec: shopfloor tool local-web-server check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Caddy: reverse proxy quick start](https://caddyserver.com/docs/quick-starts/reverse-proxy)
- [Caddy: HTTPS quick start](https://caddyserver.com/docs/quick-starts/https)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
