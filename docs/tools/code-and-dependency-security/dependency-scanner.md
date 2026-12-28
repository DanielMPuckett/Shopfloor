# Dependency scanner

Finds libraries with known flaws and lists every software part.

- **Group:** Code and dependency security, Cyber security
- **Who uses it:** Developers, Blue team
- **Existing products:** Snyk, Dependabot, Trivy, Dependency-Track
- **Status:** Selected, not built

## What it must do

- Read lock files for the main package managers.
- Compare each package with a locally stored list of known flaws.
- Produce a software parts list in SPDX and CycloneDX.
- Show licenses and flag ones the project forbids.
- Suggest the smallest update that fixes a flaw.

**It is finished when** a project with a known vulnerable package is flagged, the suggested update clears it, and the parts list opens in another tool.

## How it interacts with the system

- **Receives:** `project-files`, `app-build`
- **Produces:** `finding`, `document`
- **Saves:** The flaw list is downloaded and kept locally. The parts list is saved with each release.
- **Limits and approvals:** Updating a package follows the normal change rules. Downloading the flaw list sends no project data.
- **Works with:** [Code security scanner](../code-and-dependency-security/code-security-scanner.md), [Package registry](../delivery-and-release/package-registry.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md)

## How it is used in a pipeline

Once a week an agent applies the smallest safe updates, the tests run, and a pull request opens with the reason for each change.

**The step passes when** no known flaw above the chosen severity and no forbidden license.

```yaml
- type: custom
  name: dependency-scanner
  exec: shopfloor tool dependency-scanner scan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OSV-Scanner: scanning a project](https://google.github.io/osv-scanner/usage/scan-source)
- [Trivy: software parts lists](https://trivy.dev/docs/latest/guide/target/sbom/)

## Building notes for the Code and dependency security group

- **Possible building blocks:** Gitleaks, Trivy, OSV-Scanner, ast-grep
- **Do not write from scratch:** Vulnerability databases, encryption
- **What Shopfloor adds:** Findings become enforced rules, which is Shopfloor's core promise.
