# Release notes and versions

Sets version numbers and writes the change list.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers
- **Existing products:** semantic-release, Changesets, LaunchNotes
- **Status:** Selected, not built

## What it must do

- Suggest the next version from what changed.
- Write notes for users and for developers.
- Update version numbers everywhere.
- Create the tag and gather files.
- Show what is waiting for release.

**It is finished when** a sample history gives the right version and notes that mention every user-visible change.

## How it interacts with the system

- **Receives:** `pr`, `project-files`, `task`
- **Produces:** `document`, `package`, `project-files`
- **Saves:** Notes and version rules are project files.
- **Limits and approvals:** Creating a public release pauses for a person.
- **Works with:** [Git client](../code-workspace/git-client.md), [App store release manager](../mobile-studio/app-store-release-manager.md), [Writing checker](../documentation-studio/writing-checker.md)

## How it is used in a pipeline

The pipeline drafts notes from merged work, a person edits them, and the tag is made after approval.

**The step passes when** every merged change is in the notes or marked as internal.

```yaml
- type: custom
  name: release-notes-and-versions
  exec: shopfloor tool release-notes-and-versions draft
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [semantic-release](https://github.com/semantic-release/semantic-release)
- [auto-changelog](https://github.com/CookPete/auto-changelog)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
