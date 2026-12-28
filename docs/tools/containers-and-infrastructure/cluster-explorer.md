# Cluster explorer

Shows and controls apps running on Kubernetes.

- **Group:** Containers and infrastructure, IT
- **Who uses it:** DevOps engineers
- **Existing products:** Lens, k9s, Rancher
- **Status:** Selected, not built

## What it must do

- Connect with existing Kubernetes settings.
- Browse workloads, services and events.
- Read logs and open a shell.
- Preview a change against the live state.
- Explain why something will not start.

**It is finished when** a deliberately broken app is found and its cause explained without using a command line.

## How it interacts with the system

- **Receives:** `project-files`, `secret-ref`
- **Produces:** `log`, `service`, `finding`
- **Saves:** Access uses the user's existing settings file. No cluster data is stored in the project.
- **Limits and approvals:** Read-only at first. Changes to a shared or production cluster pause for a person.
- **Works with:** [Container manager](../containers-and-infrastructure/container-manager.md), [Infrastructure planner](../containers-and-infrastructure/infrastructure-planner.md), [Metrics dashboards](../monitoring/metrics-dashboards.md)

## How it is used in a pipeline

A pipeline previews a change, asks for approval, applies it and watches until it is healthy.

**The step passes when** all copies are ready within the time limit.

```yaml
- type: custom
  name: cluster-explorer
  exec: shopfloor tool cluster-explorer rollout-status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [K9s: commands](https://k9scli.io/topics/commands/)
- [Kubernetes: viewing pods and nodes](https://kubernetes.io/docs/tutorials/kubernetes-basics/explore/explore-intro/)

## Building notes for the Containers and infrastructure group

- **Possible building blocks:** dockerode, Podman, Kubernetes client, OpenTofu
- **Do not write from scratch:** Container engines, provider plugins
- **What Shopfloor adds:** Infrastructure plans pass the same rules and approvals as code.
