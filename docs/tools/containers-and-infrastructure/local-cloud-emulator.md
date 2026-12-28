# Local cloud emulator

Imitates cloud services on your computer for testing.

- **Group:** Containers and infrastructure, IT
- **Who uses it:** Developers, DevOps engineers
- **Existing products:** LocalStack, Azurite
- **Status:** Selected, not built

## What it must do

- Imitate common storage, queue, function and database services.
- Accept the normal cloud command lines and libraries.
- Start clean for each run.
- Load sample data.
- List clearly which calls are not supported.

**It is finished when** a sample app that uses storage and a queue passes its tests with no cloud account.

## How it interacts with the system

- **Receives:** `project-files`, `dataset`
- **Produces:** `service`, `log`
- **Saves:** Emulated data is temporary and belongs to one run unless saved.
- **Limits and approvals:** It uses fake keys only, so a mistake cannot reach a real account.
- **Works with:** [Infrastructure planner](../containers-and-infrastructure/infrastructure-planner.md), [File and object storage](../local-services/file-and-object-storage.md), [Mock API server](../api-client-and-web-traffic-inspector/mock-api-server.md)

## How it is used in a pipeline

The pipeline starts the emulator on its own port, creates the resources from the infrastructure files and tests the app.

**The step passes when** the tests pass and the app made no unsupported call.

```yaml
- type: custom
  name: local-cloud-emulator
  exec: shopfloor tool local-cloud-emulator start
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [LocalStack for AWS](https://docs.localstack.cloud/aws/)
- [LocalStack: quickstart](https://docs.localstack.cloud/aws/getting-started/quickstart)

## Building notes for the Containers and infrastructure group

- **Possible building blocks:** dockerode, Podman, Kubernetes client, OpenTofu
- **Do not write from scratch:** Container engines, provider plugins
- **What Shopfloor adds:** Infrastructure plans pass the same rules and approvals as code.
