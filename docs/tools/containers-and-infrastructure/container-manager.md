# Container manager

Builds, runs and inspects containers.

- **Group:** Containers and infrastructure, IT
- **Who uses it:** Developers, IT staff, DevOps engineers
- **Existing products:** Docker Desktop, Podman Desktop, Portainer
- **Status:** Selected, not built

## What it must do

- List, start, stop and remove containers, images and volumes.
- Show live logs, files and resource use.
- Open a terminal inside.
- Build images and explain their size.
- Work with Docker or Podman and explain what is missing if neither exists.

**It is finished when** a three-part app starts from its compose file and each part's logs are readable.

## How it interacts with the system

- **Receives:** `project-files`, `package`
- **Produces:** `service`, `package`, `log`
- **Saves:** Shopfloor reads the state from the container engine and stores only settings and names.
- **Limits and approvals:** Agents manage only containers made by their own run. Removing volumes needs approval.
- **Works with:** [Isolated run space](../safe-sandbox/isolated-run-space.md), [Cluster explorer](../containers-and-infrastructure/cluster-explorer.md), [Package registry](../delivery-and-release/package-registry.md)

## How it is used in a pipeline

A pipeline builds the image, starts it on a free port, tests it and removes it.

**The step passes when** the container becomes healthy and its tests pass.

```yaml
- type: custom
  name: container-manager
  exec: shopfloor tool container-manager run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Explore Docker Desktop](https://docs.docker.com/desktop/use-desktop/)
- [Portainer: dashboard](https://docs.portainer.io/user/docker/dashboard)

## Building notes for the Containers and infrastructure group

- **Possible building blocks:** dockerode, Podman, Kubernetes client, OpenTofu
- **Do not write from scratch:** Container engines, provider plugins
- **What Shopfloor adds:** Infrastructure plans pass the same rules and approvals as code.
