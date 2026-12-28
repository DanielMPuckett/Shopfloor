# Help desk

Receives requests and tracks them to an answer.

- **Group:** Service desk and device management, IT
- **Who uses it:** IT staff, support staff
- **Existing products:** ServiceNow, Zendesk, Freshservice
- **Status:** Selected, not built

## What it must do

- Receive requests by form, email or hand entry.
- Set priority, owner and time limits.
- Suggest answers from the wiki.
- Hold private and public replies.
- Show repeat problems.

**It is finished when** a request goes from arrival to a rated answer, with each time limit measured.

## How it interacts with the system

- **Receives:** `text`, `image`, `document`
- **Produces:** `task`, `document`
- **Saves:** Requests extend the Board. Receiving them while the computer is off needs the optional server.
- **Limits and approvals:** Agents draft replies. A person sends them unless a reply type has standing approval.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Asset inventory](../service-desk-and-device-management/asset-inventory.md), [Change and incident records](../service-desk-and-device-management/change-and-incident-records.md), [Notes and wiki](../documentation-studio/notes-and-wiki.md)

## How it is used in a pipeline

A new request starts a pipeline that gathers the user's device details and drafts a reply for approval.

**The step passes when** a person answered within the time limit.

```yaml
- type: custom
  name: help-desk
  exec: shopfloor tool help-desk status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Zendesk: the ticket lifecycle](https://support.zendesk.com/hc/en-us/articles/8263915942938-About-the-ticket-lifecycle-and-ticket-statuses)
- [Zammad: ticket basics](https://user-docs.zammad.org/en/pre-release/basics/ticket-basics.html)

## Building notes for the Service desk and device management group

- **Possible building blocks:** Existing board and Hub, osquery, Fleet, MeshCentral
- **Do not write from scratch:** Remote control protocols
- **What Shopfloor adds:** A ticket can start a pipeline, and the asset list fills itself from scans.
