# Bug tracker

Records bugs with steps, screenshots and logs, then follows them to a fix.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, developers
- **Existing products:** Jira, Bugzilla, BugHerd, Marker.io
- **Status:** Selected, not built

## What it must do

- Record steps, expected and actual result, version and severity.
- Capture screenshot, log and device details in one click.
- Spot likely duplicates.
- Follow a bug from report to verified fix.
- Link it to the test that proves the fix.

**It is finished when** a bug reported from a preview contains enough detail for an agent to reproduce it without asking.

## How it interacts with the system

- **Receives:** `image`, `log`, `finding`, `test-run`
- **Produces:** `task`, `document`
- **Saves:** Bugs are entries on the Board with extra fields, not a separate list.
- **Limits and approvals:** Agents may report bugs. Closing one needs a passing check or a person.
- **Works with:** [Work board and backlog](../project-and-product-planning/work-board-and-backlog.md), [Error tracker](../delivery-and-release/error-tracker.md), [Test case manager](../qa-workspace/test-case-manager.md)

## How it is used in a pipeline

A new bug starts a pipeline that writes a failing test first, then fixes the code until that test passes.

**The step passes when** the new test fails on the old build and passes on the fixed build.

```yaml
- type: custom
  name: bug-tracker
  exec: shopfloor tool bug-tracker verify
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Jira: bug tracking](https://www.atlassian.com/software/jira/features/bug-tracking)
- [Marker.io: the bug life cycle](https://marker.io/blog/bug-life-cycle)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
