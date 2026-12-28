# Asset and link map

Gathers public information and draws how people, domains and systems connect.

- **Group:** Security engagement workspace, Cyber security
- **Who uses it:** Red team, investigators
- **Existing products:** Maltego, SpiderFoot, Amass
- **Status:** Selected, not built

## What it must do

- Collect public details on domains, addresses and organizations from sources the user picks.
- Draw them as a linked map.
- Show where each fact came from and when.
- Merge duplicates.
- Mark which items are authorized for testing.

**It is finished when** every item on the map opens its source, and unauthorized items cannot be sent to a scanner.

## How it interacts with the system

- **Receives:** `text`, `case`, `host`
- **Produces:** `diagram`, `host`, `document`
- **Saves:** Facts and sources are kept in the engagement record.
- **Limits and approvals:** Uses lawful public sources only. Personal details about people are kept out unless the engagement needs them.
- **Works with:** [Engagement manager](../security-engagement-workspace/engagement-manager.md), [Network discovery scanner](../security-engagement-workspace/network-discovery-scanner.md), [Address and device records](../network-lab-and-packet-analyzer/address-and-device-records.md)

## How it is used in a pipeline

Starting from a company's domain, a pipeline gathers public records, draws the map and asks a person to confirm what belongs to the client.

**The step passes when** every item has a source and a date.

```yaml
- type: custom
  name: asset-and-link-map
  exec: shopfloor tool asset-and-link-map collect
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Maltego: charting a first graph](https://www.maltego.com/blog/beginners-guide-to-maltego-charting-my-first-maltego-graph/)
- [Maltego: standard entities](https://docs.maltego.com/support/solutions/articles/15000035722-introduction-to-maltego-standard-entities)

## Building notes for the Security engagement workspace group

- **Possible building blocks:** naabu, httpx, Nuclei, SecLists, Cytoscape.js, Typst
- **Do not write from scratch:** Exploit code
- **What Shopfloor adds:** Authorized targets become a locked rule, so a step cannot run outside the engagement.
