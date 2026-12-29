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

**Known security problems**: The checks run `pnpm audit --prod --audit-level high` and fail when a
package that ships with the app has a critical or high problem. To fix one:
1. Update the package.
2. If another package asks for the old version, put the fixed version under `overrides` in
   `pnpm-workspace.yaml`, with the reason.
3. If no fixed version exists, add the problem to `auditConfig.ignoreGhsas` in the same file, and
   list it here with the reason and what would solve it.

Not fixed yet: none.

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
| macOS               | 13 (Ventura)+      | Active          | Yes       |
| Ubuntu              | 20.04 LTS, 22.04 LTS, 24.04 LTS | Active | Yes |
| Fedora              | 36+                | Active          | Yes       |
| Other Linux (Debian, Arch, etc.) | Current | Best-effort | No |
| macOS < 13          | —                  | Not supported   | No        |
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

**How often to update Electron**: Electron releases a new major version about every two months
and supports only the latest three.
- **Weekly**: take the newest release of the major version in use. It carries Chromium's and
  Node.js's security fixes.
- **Within 4 months** of a new major version's stable release: move to it, or to a newer one.
- **Within 2 weeks**, or sooner, when a release fixes a critical security problem.

The support dates are on [endoflife.date/electron](https://endoflife.date/electron). Before a
major update, read Electron's
[breaking changes](https://www.electronjs.org/docs/latest/breaking-changes) for every version in
between, and update the supported systems in section 2, because Electron stops supporting old ones.
Shopfloor ships a major update as a minor version unless Shopfloor's IPC contract has to break.

| Electron in use | Released         | Support ends   |
|-----------------|------------------|----------------|
| 45              | October 20, 2026 | April 27, 2027 |

Electron 46 removes the `safeStorage` functions that `src/main/providers/keychain.ts` uses to
protect saved keys. Move that file to the asynchronous ones first.

**Native parts**: `better-sqlite3` and `node-pty` ship ready-made files that work in every
Electron and Node.js version (Node-API), so nothing is rebuilt for Electron. On Linux, `node-pty`
is built once when it is installed.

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

**Update, post-Milestone-4: `vitest.config.ts`'s default pool is now `'threads'`, not
`'forks'`.** `npx vitest run` previously intermittently failed with `Error: Worker exited
unexpectedly` (a native `node::RemoveEnvironmentCleanupHook` assertion failure surfacing from
`tinypool`'s worker-pool cleanup interacting with `better-sqlite3`'s native bindings) under
the fork pool on Windows — not correlated with any particular test file or code change, a
different file/test each time. Across M4-06, M4-07, M4-09, M4-10, and the M4 QA fix/re-check
round, `--pool=threads` was clean every single time on this Windows machine, including runs
where `--pool=forks` had just hit this exact crash on 3 of 4 files moments earlier — consistent
with the documented root cause (a native `better-sqlite3`/`tinypool` worker-pool cleanup
interaction specific to the fork pool; threads don't share that native-handle cleanup path).
The developer confirmed adopting `threads` as the actual configured default rather than a
per-run workaround (2026-12-24).

**Correction, Milestone 5: `'threads'` reduces this flake, it does not eliminate it.** At
this milestone's higher test count (711 tests), the crash reproduced 2 of 3 times in one
verification round — always at process exit, always with every visible test already passing
beforehand, never a real assertion failure. Independently reconfirmed by the PM: 1 of 3 runs
crashed the same way. So M4's "clean every single time" framing above was true for that
milestone's run count and sample size, not a durable fix — treat `'threads'` as a meaningfully
lower crash rate than `'forks'`, not a cure. The "only treat a failure as real once the same
assertion fails twice in a row" rule below still applies and is the actual safeguard; don't
rely on the pool choice alone.

**Cause found and fixed, December 2026 (PR 30).** Under `'threads'`, the process could die partway
through a run with exit code 139 and no failing test. Node unloads better-sqlite3 when the last
worker using it exits, and that worker's final garbage collection then calls into the unloaded
code. `src/shared/testing/keep-sqlite-loaded.ts`, a Vitest `globalSetup`, keeps the library loaded
from the main thread. Don't remove it. The crash doesn't show on Linux with the normal build,
because a `STB_GNU_UNIQUE` symbol stops glibc from unloading the library. To reproduce it there,
build better-sqlite3 with `-fno-gnu-unique`: 2 of 8 runs crashed without the setup file, and 0 of
23 with it. The older `'forks'` crash above was not investigated.

**If `vitest run` still fails with this error** (e.g. on a CI runner or OS where the threads
pool behaves differently, or if a future change reintroduces fork-pool usage somewhere): rerun
it before treating the failure as a real regression. Only treat a failure as real once the same
assertion fails twice in a row on the same test. This has been independently re-verified many
times across past development cycles — re-discovering and re-bisecting it from scratch each
time a cycle hits it is wasted effort; this entry exists so that stops happening.

**A second, distinct flake that was fixed (not just tracked) in the Milestone 2 retrospective**:
a Vitest worker crash whose stack trace runs through `providers/keychain.ts`'s
`safeStorage.isEncryptionAvailable()` via `ProviderRegistry.startPolling()`'s background
`pingAll()` timer — this one was a real bug, flagged across M2-03, M2-04, M2-11, and the M2 QA
report before finally being fixed: `startPolling()`'s `setInterval` is now `.unref()`'d, and
`pingAll()` now isolates each provider's `ping()` in its own try/catch, so a `safeStorage`
failure in one provider can no longer become an unhandled promise rejection that crashes the
worker. If a new flake surfaces with this exact stack trace again, it's a regression of this
fix, not the pre-existing native `tinypool`/`better-sqlite3` flake above — don't conflate the
two or re-file this as "already known, ignore."

## 9. Built-but-unwired feature debt

Across this project's history there is a recurring, specific failure shape, distinct from an
ordinary missing feature: a capability is implemented, tested, and reviewed/approved — but
never actually reaches a real call site a developer or the running app exercises. At least four
confirmed instances, across every phase of this project so far:

1. **Claude Subscription auth UI** (Full MVP cycle, ticket #10) — the original implementation
   migrated the Anthropic provider to the Claude Agent SDK correctly, but the subscription-login
   auth surface in Provider Settings was never built. Only found in the *retroactive* QA pass
   (the Full MVP cycle shipped without a QA phase at all — see `.context/retrospectives/
   mvp-completion.md`). A second, unrelated bug was found in the same fix: `ping()` was issuing
   a real billed API call every 30 seconds in the background for any configured provider.
2. **OCR image fallback** (Full MVP cycle, ticket #23) — zero prior implementation existed
   despite the ticket being marked complete; built from scratch during the same retroactive QA
   fix round.
3. **Dev-server start/stop controls and multi-terminal tabs** (Milestone 4, ticket M4-09) — the
   ticket's own prose named both as in scope ("dev server controls", "terminal tabs"); neither
   existed in the shipped `CodeScreen.tsx`. Caught by QA within the same milestone, not a phase
   review — see `.context/retrospectives/milestone-4-code-environment.md`.
4. **Tech-debt boss-fight static-analysis scan** (`runStaticAnalysis`/`syncBossesForProject`,
   built in the Full MVP cycle's ticket #24) — deliberately built as a standalone entry point
   "ready for future wiring" rather than invented a speculative call site, and correctly flagged
   as such at the time. It then sat unwired through Milestones 1–4 (four full milestones) until
   Milestone 5's M5-02 happened to need its output and rediscovered the gap mid-implementation.
   The Senior Engineer correctly escalated rather than guessing (see M5's `2026-12-24-senior-
   to-pm-boss-fight-wiring.md`), and the developer closed it as M5-12.

Instances 1–3 were each caught by QA or phase review working through that *same* milestone's own
ticket list — the `senior-engineer/SKILL.md` "Reachability" review step (added after instance 3)
is aimed at exactly that case. Instance 4 is structurally different: the gap originated in an
*earlier* milestone that correctly deferred it, and nothing short of a later specialist happening
to touch adjacent code ever resurfaced it. A within-milestone reachability check cannot catch
this, because the deferred capability was never part of the later milestone's own ticket list in
the first place.

**Recommended practice, not yet automated**: when a specialist's implementation summary says a
capability was built "standalone, ready for future wiring" or similar, that is a deferred-wiring
debt item, not a closed ticket. Before scoping a new milestone's grill session, a quick sweep for
candidates is cheap and has caught exactly this class of gap before: grep for exported service
functions that are called only from their own test file (e.g. `grep -rln "functionName" src`
limited to `*.test.ts` hits). This is a candidate list to raise explicitly during grilling, not a
reason to block scoping — some deferrals are still correct to leave deferred.
