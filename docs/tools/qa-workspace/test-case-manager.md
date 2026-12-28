# Test case manager

Stores test cases, plans, runs and results, linked to requirements.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, product owners
- **Existing products:** TestRail, Xray, Zephyr Scale, Qase
- **Status:** Selected, not built

## What it must do

- Store cases with steps, data and expected results.
- Group them in plans and runs for each release.
- Link cases to requirements, bugs and automated tests.
- Record manual results with screenshots.
- Show what is untested.

**It is finished when** for any requirement, one screen shows its cases, last results and open bugs.

## How it interacts with the system

- **Receives:** `text`, `test-run`, `design`
- **Produces:** `test-run`, `document`, `task`
- **Saves:** Cases are files in the project so they change with the code. Results are in the project database.
- **Limits and approvals:** Agents may draft cases. Only a run or a person can record a pass.
- **Works with:** [Test runner](../test-lab/test-runner.md), [Bug tracker](../qa-workspace/bug-tracker.md), [Work board and backlog](../project-and-product-planning/work-board-and-backlog.md)

## How it is used in a pipeline

A requirement starts a pipeline that drafts cases, a person edits them, and an agent automates the ones marked for it.

**The step passes when** every must-pass case in the plan has passed on this build.

```yaml
- type: custom
  name: test-case-manager
  exec: shopfloor tool test-case-manager plan-status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Introduction to TestRail](https://support.testrail.com/hc/en-us/articles/7076810203028-Introduction-to-TestRail)
- [Qase: test runs](https://docs.qase.io/general/execution/create-a-test-run)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
