# Feature flags

Turns features on or off for some users without a new release.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers, product owners
- **Existing products:** LaunchDarkly, Unleash, GrowthBook
- **Status:** Selected, not built

## What it must do

- Create on-off and multi-choice flags.
- Turn them on by user, group or percentage.
- Give each flag an owner and end date.
- Show where a flag is used in code.
- Work with the open OpenFeature standard.

**It is finished when** a feature goes from 0 to 10 to 100 percent with no new release, and the same user always sees the same choice.

## How it interacts with the system

- **Receives:** `project-files`, `text`
- **Produces:** `service`, `finding`
- **Saves:** Flags are a project file for one user, or live on the user's own server for running apps.
- **Limits and approvals:** Agents may create flags that are off. Turning one on in production needs approval.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Error tracker](../delivery-and-release/error-tracker.md), [Product analytics](../project-and-product-planning/product-analytics.md), [Build and deploy pipelines](../delivery-and-release/build-and-deploy-pipelines.md)

## How it is used in a pipeline

A release turns a flag on for 10 percent, waits, checks errors and either continues or turns it off.

**The step passes when** errors for the group with the feature stay close to those without it.

```yaml
- type: custom
  name: feature-flags
  exec: shopfloor tool feature-flags check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [LaunchDarkly: targeting rules](https://launchdarkly.com/docs/home/flags/target-rules)
- [Unleash: activation strategies](https://docs.getunleash.io/concepts/activation-strategies)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
