# Asset inventory

Lists computers, software and licenses.

- **Group:** Service desk and device management, IT
- **Who uses it:** IT staff
- **Existing products:** ServiceNow, Snipe-IT, Lansweeper
- **Status:** Selected, not built

## What it must do

- List computers, software, licenses and contracts.
- Fill details from scans.
- Assign items to people with dates.
- Warn about warranty and license ends.
- Print labels with codes.

**It is finished when** a scan updates the list without making duplicates, and each license shows how many are in use.

## How it interacts with the system

- **Receives:** `host`, `dataset`
- **Produces:** `host`, `dataset`, `task`, `finding`
- **Saves:** The list is in the local database and is the shared source of hosts for other tools.
- **Limits and approvals:** Agents suggest changes. Retiring an item needs a person.
- **Works with:** [Device manager](../service-desk-and-device-management/device-manager.md), [Address and device records](../network-lab-and-packet-analyzer/address-and-device-records.md), [Vulnerability scanner](../code-and-dependency-security/vulnerability-scanner.md)

## How it is used in a pipeline

A monthly scan is compared with the list, and missing or unknown items become tasks.

**The step passes when** no unknown device and no license used beyond its count.

```yaml
- type: custom
  name: asset-inventory
  exec: shopfloor tool asset-inventory compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Snipe-IT: inventory basics](https://snipe-it.readme.io/docs/overview)
- [Snipe-IT: managing inventory](https://snipe-it.readme.io/docs/managing-assets)

## Building notes for the Service desk and device management group

- **Possible building blocks:** Existing board and Hub, osquery, Fleet, MeshCentral
- **Do not write from scratch:** Remote control protocols
- **What Shopfloor adds:** A ticket can start a pipeline, and the asset list fills itself from scans.
