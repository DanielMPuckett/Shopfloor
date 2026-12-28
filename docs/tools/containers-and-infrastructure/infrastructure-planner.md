# Infrastructure planner

Describes servers and cloud resources as code and previews changes.

- **Group:** Containers and infrastructure, IT
- **Who uses it:** DevOps engineers, IT staff
- **Existing products:** Terraform, OpenTofu, Pulumi
- **Status:** Selected, not built

## What it must do

- Edit OpenTofu and Terraform files with completion.
- Show a plan as a plain list and a picture of what is added, changed or destroyed.
- Estimate cost from a local price list.
- Find changes made outside the files.
- Keep state safe and locked.

**It is finished when** a plan that would destroy a database is highlighted before approval.

## How it interacts with the system

- **Receives:** `project-files`, `secret-ref`
- **Produces:** `infra-plan`, `diagram`, `log`
- **Saves:** Files are in the project. State stays where the user keeps it, never in a Shopfloor service.
- **Limits and approvals:** Applying always pauses for a person. Destroying anything needs a second confirmation.
- **Works with:** [Cloud security checker](../code-and-dependency-security/cloud-security-checker.md), [Server configuration manager](../containers-and-infrastructure/server-configuration-manager.md), [Local cloud emulator](../containers-and-infrastructure/local-cloud-emulator.md)

## How it is used in a pipeline

An agent edits the files, the plan is checked for safety, a person approves that exact plan, and only it is applied.

**The step passes when** the applied plan is the same one that was approved.

```yaml
- type: custom
  name: infrastructure-planner
  exec: shopfloor tool infrastructure-planner plan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OpenTofu: core workflow](https://opentofu.org/docs/intro/core-workflow/)
- [Terraform: core workflow](https://developer.hashicorp.com/terraform/intro/core-workflow)

## Building notes for the Containers and infrastructure group

- **Possible building blocks:** dockerode, Podman, Kubernetes client, OpenTofu
- **Do not write from scratch:** Container engines, provider plugins
- **What Shopfloor adds:** Infrastructure plans pass the same rules and approvals as code.
