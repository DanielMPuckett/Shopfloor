# User directory manager

Manages users, groups and policies.

- **Group:** Local services, IT
- **Who uses it:** IT staff
- **Existing products:** Active Directory, Microsoft Entra ID, OpenLDAP
- **Status:** Selected, not built

## What it must do

- Browse and edit users, groups and devices over LDAP.
- Show who belongs to what, directly and through groups.
- Prepare new-starter and leaver tasks.
- Find unused accounts.
- Preview bulk changes.

**It is finished when** a leaver task removes all access of a test user and lists each removal.

## How it interacts with the system

- **Receives:** `secret-ref`, `dataset`
- **Produces:** `dataset`, `finding`, `task`
- **Saves:** The directory remains the source. Shopfloor stores only connection details and planned changes.
- **Limits and approvals:** Read-only until a person approves an exact change. Admin groups need a second confirmation.
- **Works with:** [Sign-in server](../local-services/sign-in-server.md), [Access path mapper](../identity-and-password-auditing/access-path-mapper.md), [Help desk](../service-desk-and-device-management/help-desk.md)

## How it is used in a pipeline

A new-starter form starts a pipeline that prepares the account and groups, and a person approves the list.

**The step passes when** every account matches its role and no leaver is still active.

```yaml
- type: custom
  name: user-directory-manager
  exec: shopfloor tool user-directory-manager check-access
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Microsoft: Active Directory security groups](https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/manage/understand-security-groups)
- [Microsoft: LDAP basics](https://learn.microsoft.com/en-us/azure/azure-netapp-files/lightweight-directory-access-protocol)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
