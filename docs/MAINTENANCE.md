# Shopfloor Maintenance Guide

This document defines how the Shopfloor project is maintained over time: dependency update
policy, platform support lifecycle, security reporting, release cadence, and upgrade policies.

---

## 1. Dependency Update Policy

Shopfloor uses **Dependabot** for automated dependency PR generation. Dependabot is configured
to open PRs for:
- npm dependencies (weekly, grouped by ecosystem)
- GitHub Actions (monthly)

**Manual sweep cadence**: Maintainers perform a manual dependency audit on the first Monday of
each month. This catches packages that Dependabot does not auto-update (major versions with
breaking changes) and verifies that all production dependencies remain MIT/Apache/BSD licensed.

**Version pinning**: Production dependencies are pinned to exact versions in `package.json`.
Dev dependencies use caret ranges (`^`). This ensures reproducible builds across machines and
CI environments.

**Breaking dependency upgrades**: A dependency upgrade that introduces a breaking API change
requires a Shopfloor minor version bump (or major, if it forces a breaking change in
`shopfloor.yaml` schema). The changelog must document the upgrade and any required developer
action.

**License check**: All new and updated dependencies must be MIT, Apache 2.0, or BSD licensed.
Incompatible licenses (GPL, AGPL, SSPL) are not permitted. The CI pipeline runs a license
audit on every PR.

---

## 2. Platform Support Matrix

| Platform            | Version            | Support Level   | CI Tested |
|---------------------|--------------------|-----------------|-----------|
| Windows             | 10, 11             | Active          | Yes       |
| macOS               | 12 (Monterey)+     | Active          | Yes       |
| Ubuntu              | 20.04 LTS, 22.04 LTS, 24.04 LTS | Active | Yes |
| Fedora              | 36+                | Active          | Yes       |
| Other Linux (Debian, Arch, etc.) | Current | Best-effort | No |
| macOS < 12          | —                  | Not supported   | No        |
| Windows < 10        | —                  | Not supported   | No        |

**Active support**: Bugs on these platforms are treated as release blockers.

**Best-effort support**: Community contributions are welcome; maintainers will not block
releases for issues that only affect best-effort platforms.

**No mandatory Docker dependency**: Shopfloor must function without Docker installed. Features
that use Docker (dynamic port isolation with Docker Compose) are optional and are tested
separately.

---

## 3. Security Policy

Security vulnerabilities must be reported **privately** before public disclosure.

**Reporting path**: Open a [GitHub Security Advisory](https://github.com/DanielMPuckett/Shopfloor/security/advisories/new)
in the Shopfloor repository. Do not open a public issue for a security vulnerability.

For more details, see `SECURITY.md` (forthcoming). Until that file exists, the GitHub Security
Advisory path above is the canonical reporting mechanism.

**Response SLA**:
- Maintainers acknowledge security reports within **5 business days**.
- A fix or mitigation plan is communicated within **30 days** for critical/high severity issues.
- Low/medium severity issues are tracked and fixed in the normal release cycle.

**Scope**: Vulnerabilities in Shopfloor itself (credential handling, local privilege escalation,
IPC exposure) are in scope. Vulnerabilities in AI providers or in the developer's own project
code are not in scope for Shopfloor's security process.

---

## 4. Release Cadence

Shopfloor uses **semantic versioning**: `MAJOR.MINOR.PATCH`.

| Component | Triggers                                              |
|-----------|-------------------------------------------------------|
| `PATCH`   | Bug fixes, security patches, documentation updates    |
| `MINOR`   | New features, non-breaking `shopfloor.yaml` schema additions, new provider support |
| `MAJOR`   | Breaking changes in `shopfloor.yaml` schema, breaking API changes |

**Release channels**:

- **`stable`**: Production-ready releases. Tagged `vMAJOR.MINOR.PATCH` in Git. Distributed
  via Electron auto-updater, `brew`, `winget`, and direct binary download.
- **`beta`**: Pre-release builds for early adopters. Tagged `vMAJOR.MINOR.PATCH-beta.N`.
  Available via the beta auto-updater channel and direct download.

The active channel is set in the user's `~/.shopfloor/config.yaml`:
```yaml
channel: stable   # or: beta
```

**Release rhythm** (target, not guaranteed for open source):
- Patch releases: as needed for bugs and security fixes.
- Minor releases: monthly for active development periods.
- Major releases: infrequently; require a migration guide.

**Git tagging**: Every release is tagged in the main branch. Release notes are published as
GitHub Releases alongside each tag.

**Release process**: See [RELEASING.md](./RELEASING.md) for the full, repeatable
build-and-publish process (a tag push triggers CI to build and publish all three
platforms' artifacts). Verifying that user data (project registrations, task/run
history) survives the update from the previous release is a **required step for
every release** per RELEASING.md §3 — not a one-time manual check — and must pass
before the draft GitHub Release is published.

---

## 5. Breaking Change Policy for `shopfloor.yaml`

`shopfloor.yaml` is committed to developers' project repositories. Breaking changes to its
schema affect every developer who upgrades Shopfloor, including those who upgrade silently
via auto-updater.

**What constitutes a breaking change**:
- Removing a field that was previously valid.
- Changing the type of an existing field (e.g., string → array).
- Changing the semantics of an existing field such that existing values produce different behavior.
- Renaming a top-level key.

**What is not a breaking change**:
- Adding a new optional field with a sensible default.
- Adding new valid values to an enum field.
- Deprecating a field (with a warning) while keeping it functional.

**Migration support**:
- Breaking schema changes require a Shopfloor **major version bump**.
- The `version:` field in `shopfloor.yaml` (currently `version: 1`) is incremented for
  each major schema revision.
- Shopfloor ships a migration tool (`shopfloor migrate`) that reads an older `shopfloor.yaml`
  and produces an updated version. The original file is renamed as a backup.
- The changelog for a major release includes a migration guide with the exact changes required.

**Deprecation policy**: Fields can be deprecated in a minor release (with a UI warning and
docs update) and removed in the next major release. Maintainers try to give at least one
minor release of deprecation notice before removal.

---

## 6. Electron and Node.js Upgrade Policy

Shopfloor bundles its own Electron runtime (and therefore its own Chromium and Node.js).
The host machine does not need Node.js installed.

**Electron major version adoption**:
- Shopfloor targets upgrading to a new Electron major version within **4 months** of its
  stable release.
- The upgrade timeline is shortened to **immediately** (or within 2 weeks) for releases that
  address a critical security CVE in Chromium or Node.js.
- Electron major upgrades are shipped as Shopfloor minor versions unless they require
  breaking changes in Shopfloor's IPC contract.

**Supported Node.js version**:
- Shopfloor does not enforce a minimum Node.js version on the host machine (the app is
  self-contained via Electron).
- The Node.js version used in CI and for local development is pinned in `.node-version` or
  `.nvmrc` in the repository root. This is updated with each Electron major upgrade.

**End-of-life Electron versions**: Electron versions that have reached end-of-life (no security
patches from the Electron team) are not used. Shopfloor will ship an update to a supported
Electron version before the previous one reaches EOL.

---

## 7. Issue Triage SLA

Shopfloor is an open-source project maintained on a best-effort basis.

| Issue type        | Expected initial response |
|-------------------|---------------------------|
| Security vulnerability | 5 business days (via GitHub Security Advisory) |
| Bug report (crash / data loss) | 1 week |
| Bug report (other) | 2 weeks |
| Feature request   | 2 weeks (to acknowledge and label) |
| Question / discussion | No SLA; community responses welcome |

**Labels**: Issues are triaged using the project's standard label vocabulary
(`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See
`docs/agents/triage-labels.md` for definitions.

Maintainers reserve the right to close issues that have been inactive for 60 days after
a `needs-info` label is applied with no response from the reporter.

---

## 8. Known Test-Suite Flakiness

`npx vitest run` intermittently fails with `Error: Worker exited unexpectedly` (a native
`node::RemoveEnvironmentCleanupHook` assertion failure surfacing from `tinypool`'s worker-pool
cleanup interacting with `better-sqlite3`'s native bindings) on Windows. It is not correlated
with any particular test file or code change — reruns on an unchanged tree crash a different
file/test each time, and a clean run is reliably one retry away.

**If `vitest run` fails with this error**: rerun it (do not treat the failure report as a real
regression, and do not spend time bisecting). Only treat a failure as real once the same
assertion fails twice in a row on the same test. This has been independently re-verified many
times across past development cycles — re-discovering and re-bisecting it from scratch each
time a cycle hits it is wasted effort; this entry exists so that stops happening.
