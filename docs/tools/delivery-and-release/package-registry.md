# Package registry

Stores private packages and container images.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers, DevOps engineers
- **Existing products:** JFrog Artifactory, Sonatype Nexus, Verdaccio
- **Status:** Selected, not built

## What it must do

- Store private npm, Python and container packages.
- Keep local copies of public packages.
- Record who made each version and from which run.
- Check packages for known flaws.
- Clean up old versions by rule.

**It is finished when** an install works from the registry with the internet switched off.

## How it interacts with the system

- **Receives:** `package`, `app-build`
- **Produces:** `package`, `finding`
- **Saves:** Packages are in local storage or on the user's own server.
- **Limits and approvals:** A version number can never be reused. Putting a package on a public registry needs a person.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Dependency scanner](../code-and-dependency-security/dependency-scanner.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

A release pipeline adds a signed package, then installs it in a clean run space to prove that it works.

**The step passes when** the installed package matches the built one by hash.

```yaml
- type: custom
  name: package-registry
  exec: shopfloor tool package-registry verify
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Verdaccio: what is it?](https://www.verdaccio.org/docs/what-is-verdaccio/)
- [Sonatype Nexus: npm registry](https://help.sonatype.com/en/npm-registry.html)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
