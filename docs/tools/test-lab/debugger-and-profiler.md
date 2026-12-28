# Debugger and profiler

Steps through running code and shows what is slow.

- **Group:** Test lab, Software engineering
- **Who uses it:** Developers
- **Existing products:** Visual Studio, Chrome DevTools, GDB
- **Status:** Selected, not built

## What it must do

- Set breakpoints, step, and inspect values in the main languages.
- Attach to a running program or a failed test.
- Record processor and memory use as a flame chart.
- Find memory that is never released.
- Compare two profiles.

**It is finished when** a person can stop on a failing test line, change a value and continue, in JavaScript and Python.

## How it interacts with the system

- **Receives:** `project-files`, `binary`, `test-run`
- **Produces:** `log`, `evidence`, `metric`
- **Saves:** Breakpoints are local. Saved profiles belong to a run.
- **Limits and approvals:** Agents may debug processes from their own run only.
- **Works with:** [Code editor](../code-workspace/code-editor.md), [Test runner](../test-lab/test-runner.md), [Request tracing](../monitoring/request-tracing.md)

## How it is used in a pipeline

When a speed check fails, the pipeline records a profile and gives the slowest calls to the agent.

**The step passes when** the measured time or memory stays within the limit.

```yaml
- type: custom
  name: debugger-and-profiler
  exec: shopfloor tool debugger-and-profiler profile
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Chrome DevTools: debug JavaScript](https://developer.chrome.com/docs/devtools/javascript)
- [Chrome DevTools: performance panel](https://developer.chrome.com/docs/devtools/performance/overview)
- [Debugging with GDB](https://sourceware.org/gdb/current/onlinedocs/gdb)

## Building notes for the Test lab group

- **Possible building blocks:** Playwright, fast-check, Schemathesis, autocannon, axe-core
- **Do not write from scratch:** Browsers, native debuggers
- **What Shopfloor adds:** A failing input is saved as a permanent regression test.
