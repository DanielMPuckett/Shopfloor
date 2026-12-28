# Build and deploy pipelines

Builds, tests and releases an app to your own servers or cloud.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers, DevOps engineers
- **Existing products:** CircleCI, GitHub Actions, Jenkins, Octopus Deploy
- **Status:** Selected, not built

## What it must do

- Provide ready steps to build, test, package and deploy.
- Run on this computer or the user's own machines.
- Reuse finished work from earlier runs.
- Release to a few users first and go back quickly.
- Read existing GitHub Actions files where possible.

**It is finished when** a sample app is built, deployed to a user's own server, and returned to the old version with one action.

## How it interacts with the system

- **Receives:** `project-files`, `package`, `secret-ref`
- **Produces:** `app-build`, `package`, `service`, `log`
- **Saves:** These are normal Shopfloor pipelines, saved in the project file.
- **Limits and approvals:** Production always pauses for a person, and the way back is tested before the release.
- **Works with:** [Preview sites](../delivery-and-release/preview-sites.md), [Package registry](../delivery-and-release/package-registry.md), [Uptime checks](../monitoring/uptime-checks.md)

## How it is used in a pipeline

A merge starts the build, tests and staging release. A person approves production, and a health check decides whether to keep it.

**The step passes when** the health check passes for the chosen time after release.

```yaml
- type: custom
  name: build-and-deploy-pipelines
  exec: shopfloor tool build-and-deploy-pipelines deploy
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GitHub Actions: understanding the basics](https://docs.github.com/articles/getting-started-with-github-actions)
- [GitLab CI/CD: get started](https://docs.gitlab.com/ci/)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
