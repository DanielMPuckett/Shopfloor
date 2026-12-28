# Change and incident records

Tracks planned changes, outages and approvals.

- **Group:** Service desk and device management, IT
- **Who uses it:** IT staff
- **Existing products:** ServiceNow, Jira Service Management
- **Status:** Selected, not built

## What it must do

- Record planned changes with risk, steps and a way back.
- Collect approvals.
- Warn when changes overlap.
- Record outages with a timeline.
- Link an outage to the change that caused it.

**It is finished when** any outage shows recent changes to the same system, and any change shows who approved it.

## How it interacts with the system

- **Receives:** `task`, `alert`, `infra-plan`
- **Produces:** `document`, `task`, `case`
- **Saves:** Records are in the local database and cannot be edited after closing, only added to.
- **Limits and approvals:** Approval is always a person's.
- **Works with:** [Help desk](../service-desk-and-device-management/help-desk.md), [Incident response playbooks](../detection-and-log-analysis/incident-response-playbooks.md), [Build and deploy pipelines](../delivery-and-release/build-and-deploy-pipelines.md)

## How it is used in a pipeline

A production deploy creates its change record, waits for approval, and closes it with the test result.

**The step passes when** the change is approved, inside its time window and has a tested way back.

```yaml
- type: custom
  name: change-and-incident-records
  exec: shopfloor tool change-and-incident-records check-change
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Atlassian: incident management process](https://www.atlassian.com/incident-management/itsm)
- [ServiceNow: what is incident management?](https://www.servicenow.com/products/itsm/what-is-incident-management.html)

## Building notes for the Service desk and device management group

- **Possible building blocks:** Existing board and Hub, osquery, Fleet, MeshCentral
- **Do not write from scratch:** Remote control protocols
- **What Shopfloor adds:** A ticket can start a pipeline, and the asset list fills itself from scans.
