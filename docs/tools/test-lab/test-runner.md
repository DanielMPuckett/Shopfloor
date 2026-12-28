# Test runner

Finds, runs and explains unit, integration and browser tests.

- **Group:** Test lab, Software engineering
- **Who uses it:** Developers, QA testers
- **Existing products:** Playwright, Cypress, Vitest, pytest
- **Status:** Selected, not built

## What it must do

- Find tests from the main frameworks and show them in one tree.
- Run all, changed or failed tests while files change.
- Show the failing line, values and screenshot.
- Spot tests that pass and fail at random.
- Keep coverage and time history.

**It is finished when** a mixed JavaScript and Python project shows all tests in one list and reruns only the failed ones.

## How it interacts with the system

- **Receives:** `project-files`, `pr`
- **Produces:** `test-run`, `log`
- **Saves:** Results and history are in the project database.
- **Limits and approvals:** A test that disappears or becomes skipped stops the run for a person.
- **Works with:** [Input and output testing](../test-lab/input-and-output-testing.md), [Browser and device testing](../qa-workspace/browser-and-device-testing.md), [Code quality checker](../code-workspace/code-quality-checker.md)

## How it is used in a pipeline

This is the standard test step. A failure goes to the agent with the exact error, up to the loop limit.

**The step passes when** all required tests pass and none were removed or skipped.

```yaml
- type: custom
  name: test-runner
  exec: shopfloor tool test-runner run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Playwright: UI mode](https://playwright.dev/docs/test-ui-mode)
- [Playwright: running and debugging tests](https://playwright.dev/docs/running-tests)
- [Vitest UI](https://v4.vitest.dev/guide/ui)

## Building notes for the Test lab group

- **Possible building blocks:** Playwright, fast-check, Schemathesis, autocannon, axe-core
- **Do not write from scratch:** Browsers, native debuggers
- **What Shopfloor adds:** A failing input is saved as a permanent regression test.
