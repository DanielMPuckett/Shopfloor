# Fuzzer

Feeds broken input to a program to find crashes and flaws.

- **Group:** Test lab, Software engineering
- **Who uses it:** Red team, developers
- **Existing products:** AFL++, libFuzzer, Mayhem
- **Status:** Selected, not built

## What it must do

- Send changed and broken input to a program, file reader or API.
- Use code coverage to reach new paths when source is available.
- Detect crashes, hangs and memory errors.
- Group crashes that share a cause.
- Continue from where the last session stopped.

**It is finished when** a known crash in a sample parser is found, grouped and reproduced from one saved file.

## How it interacts with the system

- **Receives:** `binary`, `project-files`, `service`
- **Produces:** `finding`, `evidence`, `dataset`
- **Saves:** Useful inputs and crash files are saved in the project so later runs start stronger.
- **Limits and approvals:** Runs only inside the run space. Fuzzing a remote service needs an authorized target.
- **Works with:** [Isolated run space](../safe-sandbox/isolated-run-space.md), [Input and output testing](../test-lab/input-and-output-testing.md), [Debugger and profiler](../test-lab/debugger-and-profiler.md)

## How it is used in a pipeline

A nightly pipeline fuzzes the file readers for an hour, and each new crash opens a bug with its input attached.

**The step passes when** no new crash or hang in the time allowed.

```yaml
- type: custom
  name: fuzzer
  exec: shopfloor tool fuzzer fuzz
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [libFuzzer](https://llvm.org/docs/LibFuzzer.html)
- [AFL++: how it approaches fuzzing](https://aflplus.plus/docs/afl-fuzz_approach/)
- [Coverage-guided and black-box fuzzing](https://google.github.io/clusterfuzz/reference/coverage-guided-vs-blackbox/)

## Building notes for the Test lab group

- **Possible building blocks:** Playwright, fast-check, Schemathesis, autocannon, axe-core
- **Do not write from scratch:** Browsers, native debuggers
- **What Shopfloor adds:** A failing input is saved as a permanent regression test.
