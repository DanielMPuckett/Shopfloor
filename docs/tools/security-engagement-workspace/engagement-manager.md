# Engagement manager

Records authorized targets, dates, rules, evidence and progress for a security test.

- **Group:** Security engagement workspace, Cyber security
- **Who uses it:** Red team, consultants
- **Existing products:** PlexTrac, AttackForge, Dradis
- **Status:** Selected, not built

## What it must do

- Record the client, written permission, authorized targets, dates and forbidden actions.
- Give each tool that list to obey.
- Track tasks from planning to retest.
- Keep every action and proof with its time.
- Close an engagement and remove its access.

**It is finished when** a scan aimed one address outside the list is refused and the refusal is recorded.

## How it interacts with the system

- **Receives:** `document`, `host`, `text`
- **Produces:** `case`, `evidence`, `task`
- **Saves:** Each engagement has its own encrypted local record, separate from other clients.
- **Limits and approvals:** Only a person can create or change the authorized list. Agents can read it.
- **Works with:** [Network discovery scanner](../security-engagement-workspace/network-discovery-scanner.md), [Findings and report writer](../security-engagement-workspace/findings-and-report-writer.md), [Exploit validation](../security-engagement-workspace/exploit-validation.md)

## How it is used in a pipeline

Starting an engagement loads its targets as a locked rule, then runs discovery, checks and reporting in order.

**The step passes when** permission is on file, the date is inside the window, and every target is on the list.

```yaml
- type: custom
  name: engagement-manager
  exec: shopfloor tool engagement-manager check-scope
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [PTES: pre-engagement](http://www.pentest-standard.org/index.php/Pre-engagement)
- [Dradis: from scoping to retest](https://dradis.com/academy/pentesting/penetration-testing-management.html)

## Building notes for the Security engagement workspace group

- **Possible building blocks:** naabu, httpx, Nuclei, SecLists, Cytoscape.js, Typst
- **Do not write from scratch:** Exploit code
- **What Shopfloor adds:** Authorized targets become a locked rule, so a step cannot run outside the engagement.
