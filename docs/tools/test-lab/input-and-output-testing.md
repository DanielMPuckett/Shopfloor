# Input and output testing

Tests software from its inputs and outputs alone, using many generated cases.

- **Group:** Test lab, Software engineering
- **Who uses it:** QA testers, developers
- **Existing products:** Schemathesis, Hypothesis, fast-check
- **Status:** Selected, not built

## What it must do

- Describe allowed inputs and what must always be true of outputs.
- Generate many cases, including awkward ones.
- Reduce a failure to its smallest example.
- Read an API description and test each endpoint from it.
- Work on functions, commands and services without seeing their code.

**It is finished when** a planted off-by-one fault is found and reduced to the smallest failing input.

## How it interacts with the system

- **Receives:** `service`, `binary`, `project-files`, `text`
- **Produces:** `test-run`, `dataset`
- **Saves:** Failing inputs are saved as permanent tests in the project.
- **Limits and approvals:** The agent that wrote the code does not write the promises it is tested against.
- **Works with:** [Fuzzer](../test-lab/fuzzer.md), [Test runner](../test-lab/test-runner.md), [Test data generator](../qa-workspace/test-data-generator.md)

## How it is used in a pipeline

An agent writes a function, this tool attacks it with generated input, and the smallest failure goes back to the agent.

**The step passes when** no broken promise is found in the chosen number of cases.

```yaml
- type: custom
  name: input-and-output-testing
  exec: shopfloor tool input-and-output-testing test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [fast-check: what is property-based testing?](https://fast-check.dev/docs/introduction/what-is-property-based-testing/)
- [Hypothesis](https://hypothesis.readthedocs.io/en/latest/)

## Building notes for the Test lab group

- **Possible building blocks:** Playwright, fast-check, Schemathesis, autocannon, axe-core
- **Do not write from scratch:** Browsers, native debuggers
- **What Shopfloor adds:** A failing input is saved as a permanent regression test.
