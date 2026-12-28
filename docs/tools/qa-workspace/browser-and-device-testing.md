# Browser and device testing

Runs tests across browsers, emulators and connected phones.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, mobile developers
- **Existing products:** BrowserStack, Sauce Labs, LambdaTest, Appium
- **Status:** Selected, not built

## What it must do

- Run tests in the main browser engines.
- Run on emulators, simulators and connected phones.
- Share the work across several devices.
- Record video, logs and network for each run.
- Show results in one grid.

**It is finished when** one test suite runs on three browsers and one real phone, with failures shown by device.

## How it interacts with the system

- **Receives:** `service`, `app-build`, `project-files`
- **Produces:** `test-run`, `video`, `log`
- **Saves:** The device list is local. The browsers and sizes to test are in the project's settings.
- **Limits and approvals:** Safari itself and iPhone simulators need a Mac. The tool says so instead of hiding the gap.
- **Works with:** [Test runner](../test-lab/test-runner.md), [Phone emulator and simulator](../mobile-studio/phone-emulator-and-simulator.md), [Connected phone manager](../mobile-studio/connected-phone-manager.md)

## How it is used in a pipeline

The pipeline runs the short suite on every change and the full device grid before a release.

**The step passes when** the suite passes on every device marked as required.

```yaml
- type: custom
  name: browser-and-device-testing
  exec: shopfloor tool browser-and-device-testing run-grid
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [BrowserStack: Appium tutorial](https://www.browserstack.com/guide/appium-tutorial-for-testing)
- [BrowserStack: real device cloud](https://www.browserstack.com/real-device-cloud)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
