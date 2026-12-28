# Error tracker

Collects and groups errors from running apps.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers, QA testers
- **Existing products:** Sentry, Rollbar, Bugsnag, GlitchTip
- **Status:** Selected, not built

## What it must do

- Receive errors from web, server, desktop and mobile apps.
- Group the ones with the same cause.
- Show the original code line, version and steps before it.
- Say which change likely caused it.
- Notice when a fixed error returns.

**It is finished when** 1,000 copies of one error appear as one entry that points to the right line and change.

## How it interacts with the system

- **Receives:** `log`, `service`, `project-files`
- **Produces:** `alert`, `task`, `finding`
- **Saves:** Errors are in the local database, or on the user's own server for apps in use. It accepts the common Sentry message format.
- **Limits and approvals:** Personal data is removed before an error is stored or shown to an agent.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Bug tracker](../qa-workspace/bug-tracker.md), [Mobile crash reporter](../mobile-studio/mobile-crash-reporter.md), [Request tracing](../monitoring/request-tracing.md)

## How it is used in a pipeline

A new error starts a pipeline that writes a failing test, fixes the code and links the pull request to the error.

**The step passes when** no new error group appears in the time after a release.

```yaml
- type: custom
  name: error-tracker
  exec: shopfloor tool error-tracker check-release
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Sentry: issues](https://docs.sentry.io/product/issues/)
- [Sentry: issue grouping](https://docs.sentry.io/concepts/data-management/event-grouping/)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
