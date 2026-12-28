# Sign-in server

Adds logins, single sign-on and extra sign-in checks to apps.

- **Group:** Local services, IT
- **Who uses it:** Developers, IT staff
- **Existing products:** Okta, Auth0, Keycloak
- **Status:** Selected, not built

## What it must do

- Provide sign-up, sign-in, reset and extra sign-in checks.
- Support OpenID Connect and SAML.
- Manage users, roles and app connections.
- Match the look of the user's app.
- Record sign-in events.

**It is finished when** a sample web and mobile app share one sign-in, with an extra check by authenticator app.

## How it interacts with the system

- **Receives:** `service`, `project-files`
- **Produces:** `service`, `log`
- **Saves:** Settings are in the project. Accounts for real use are on the user's own server.
- **Limits and approvals:** Use a proven sign-in engine and do not write new security methods. Real user changes need a person.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [User directory manager](../local-services/user-directory-manager.md), [API client](../api-client-and-web-traffic-inspector/api-client.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

Each test run starts a fresh server with test users and checks allowed and refused sign-ins for every role.

**The step passes when** each role can reach only what it should.

```yaml
- type: custom
  name: sign-in-server
  exec: shopfloor tool sign-in-server test-roles
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Keycloak: getting started](https://www.keycloak.org/getting-started/getting-started-zip)
- [Auth0: single sign-on](https://auth0.com/docs/authenticate/single-sign-on)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
