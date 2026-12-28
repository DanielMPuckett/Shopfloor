# Visual comparison testing

Compares screenshots and flags unwanted changes.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, front-end developers
- **Existing products:** Applitools Eyes, Percy, Chromatic
- **Status:** Selected, not built

## What it must do

- Take screenshots of pages and components at set sizes.
- Compare them with approved pictures and ignore tiny drawing differences.
- Mask areas that always change.
- Group the same change across many screens.
- Approve or reject with one key.

**It is finished when** a one-pixel anti-aliasing change is ignored while a moved button is flagged.

## How it interacts with the system

- **Receives:** `service`, `design`, `image`
- **Produces:** `test-run`, `image`, `finding`
- **Saves:** Approved pictures are stored in the project by size and system.
- **Limits and approvals:** Agents can never approve a new picture. That is the person's decision.
- **Works with:** [Test runner](../test-lab/test-runner.md), [Design system manager](../design-studio/design-system-manager.md), [Code review](../code-workspace/code-review.md)

## How it is used in a pipeline

After a style change, the pipeline shows a person only the screens that look different, side by side.

**The step passes when** no unapproved difference above the chosen limit.

```yaml
- type: custom
  name: visual-comparison-testing
  exec: shopfloor tool visual-comparison-testing compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Applitools: overview of visual testing](https://applitools.com/docs/eyes/getting-started/overview)
- [Percy: visual testing](https://www.browserstack.com/percy/visual-testing)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
