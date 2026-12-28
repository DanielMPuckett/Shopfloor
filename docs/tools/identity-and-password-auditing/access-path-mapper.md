# Access path mapper

Shows how a normal account could reach admin rights.

- **Group:** Identity and password auditing, Cyber security
- **Who uses it:** Red team, Blue team
- **Existing products:** BloodHound, PingCastle
- **Status:** Selected, not built

## What it must do

- Read users, groups, computers and rights with approved access.
- Draw the shortest routes to admin rights.
- Rank which single change closes the most routes.
- Explain each link in plain words.
- Compare before and after.

**It is finished when** a practice domain with three known routes shows all three, and closing one removes it from the map.

## How it interacts with the system

- **Receives:** `case`, `host`, `dataset`
- **Produces:** `diagram`, `finding`, `task`
- **Saves:** The map holds sensitive data, so it is encrypted within the engagement or the user's own records.
- **Limits and approvals:** Reading needs an authorized scope. The tool shows routes and does not use them.
- **Works with:** [User directory manager](../local-services/user-directory-manager.md), [Password strength auditor](../identity-and-password-auditing/password-strength-auditor.md), [Cloud security checker](../code-and-dependency-security/cloud-security-checker.md)

## How it is used in a pipeline

A monthly read is compared with the last one, and any new route to admin rights becomes a high-priority task.

**The step passes when** no new route from a normal account to admin rights.

```yaml
- type: custom
  name: access-path-mapper
  exec: shopfloor tool access-path-mapper compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [BloodHound: introduction](https://bloodhound.specterops.io/get-started/introduction)
- [BloodHound: search and pathfinding](https://bloodhound.specterops.io/analyze-data/explore/search#pathfinding)

## Building notes for the Identity and password auditing group

- **Possible building blocks:** BloodHound CE, hashcat
- **Do not write from scratch:** Cracking kernels (hashcat)
- **What Shopfloor adds:** Each finding comes with the fix and a re-check.
