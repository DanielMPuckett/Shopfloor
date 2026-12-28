# Test recorder

Records clicks and turns them into repeatable tests without code.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, product owners
- **Existing products:** Katalon, mabl, Ranorex, TestComplete
- **Status:** Selected, not built

## What it must do

- Record clicks, typing and checks in a browser or phone app.
- Turn the recording into readable steps and test code.
- Choose stable names for elements.
- Repair a step when the screen changes and show the repair.
- Let users add loops, data and conditions without code.

**It is finished when** a person who does not code records a purchase flow that passes five times in a row.

## How it interacts with the system

- **Receives:** `service`, `app-build`
- **Produces:** `project-files`, `test-run`
- **Saves:** Recordings are saved as normal test files in the project.
- **Limits and approvals:** Passwords typed while recording are replaced with vault references.
- **Works with:** [Test runner](../test-lab/test-runner.md), [Browser and device testing](../qa-workspace/browser-and-device-testing.md), [Test case manager](../qa-workspace/test-case-manager.md)

## How it is used in a pipeline

A tester records a flow once, and the pipeline runs it on every change in the chosen browsers.

**The step passes when** the recorded test passes and needed no unapproved repair.

```yaml
- type: custom
  name: test-recorder
  exec: shopfloor tool test-recorder replay
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Playwright: test generator](https://playwright.dev/docs/codegen)
- [Katalon: record and play back](https://docs.katalon.com/katalon-studio/record-and-spy/webui-record-and-spy-utilities/create-test-cases-with-record-and-playback-in-katalon-studio)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
