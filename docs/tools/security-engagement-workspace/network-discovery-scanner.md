# Network discovery scanner

Finds machines, open ports and services inside the authorized scope.

- **Group:** Security engagement workspace, Cyber security
- **Who uses it:** Red team, Blue team, IT staff
- **Existing products:** Nmap, Masscan, naabu
- **Status:** Selected, not built

## What it must do

- Find live hosts, open ports and services.
- Offer slow, normal and fast speeds.
- Name service versions with a confidence level.
- Compare with the last scan.
- Send results to the asset list.

**It is finished when** a lab network with ten known services is mapped correctly at each speed.

## How it interacts with the system

- **Receives:** `host`, `case`
- **Produces:** `host`, `finding`, `diagram`
- **Saves:** Results belong to the engagement or to the user's own network records.
- **Limits and approvals:** Refuses any address outside the authorized list and honors the time window.
- **Works with:** [Engagement manager](../security-engagement-workspace/engagement-manager.md), [Vulnerability scanner](../code-and-dependency-security/vulnerability-scanner.md), [Address and device records](../network-lab-and-packet-analyzer/address-and-device-records.md)

## How it is used in a pipeline

Discovery runs first, its hosts flow one by one into later checks, and new hosts wait for a person to confirm.

**The step passes when** the scan completes and touched only authorized addresses.

```yaml
- type: custom
  name: network-discovery-scanner
  exec: shopfloor tool network-discovery-scanner discover
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Nmap: port scanning tutorial](https://nmap.org/book/port-scanning-tutorial.html)
- [Nmap: the phases of a scan](https://nmap.org/book/nmap-phases.html)

## Building notes for the Security engagement workspace group

- **Possible building blocks:** naabu, httpx, Nuclei, SecLists, Cytoscape.js, Typst
- **Do not write from scratch:** Exploit code
- **What Shopfloor adds:** Authorized targets become a locked rule, so a step cannot run outside the engagement.
