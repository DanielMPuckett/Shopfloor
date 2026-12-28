# Device manager

Applies settings, updates and policies to many devices.

- **Group:** Service desk and device management, IT
- **Who uses it:** IT staff
- **Existing products:** Microsoft Intune, Jamf, NinjaOne, Fleet
- **Status:** Selected, not built

## What it must do

- Enroll Windows, macOS and Linux computers with the owner's agreement.
- Show settings, updates and encryption.
- Apply policies to groups.
- Install and remove software.
- Lock a lost device.

**It is finished when** a policy reaches three test computers, and one that breaks it is reported within an hour.

## How it interacts with the system

- **Receives:** `host`, `project-files`
- **Produces:** `host`, `finding`, `log`
- **Saves:** Policies are project files. Managing devices that come and go needs the optional server.
- **Limits and approvals:** Users can see what is managed. Wiping a device needs typed confirmation. Phone management needs Apple and Google approval, so it comes later.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Asset inventory](../service-desk-and-device-management/asset-inventory.md), [Endpoint monitor](../detection-and-log-analysis/endpoint-monitor.md), [Server configuration manager](../containers-and-infrastructure/server-configuration-manager.md)

## How it is used in a pipeline

A new policy is tried on one test computer, then a small group, then everyone after approval.

**The step passes when** every device in the group follows the policy.

```yaml
- type: custom
  name: device-manager
  exec: shopfloor tool device-manager check-policy
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Microsoft Intune: core concepts](https://learn.microsoft.com/en-us/intune/fundamentals/core-concepts)
- [Microsoft Intune: device enrollment guide](https://learn.microsoft.com/en-us/intune/device-enrollment/guide)

## Building notes for the Service desk and device management group

- **Possible building blocks:** Existing board and Hub, osquery, Fleet, MeshCentral
- **Do not write from scratch:** Remote control protocols
- **What Shopfloor adds:** A ticket can start a pipeline, and the asset list fills itself from scans.
