# Test data generator

Creates realistic but fake data for tests.

- **Group:** QA workspace, QA
- **Who uses it:** QA testers, developers
- **Existing products:** Mockaroo, Tonic, Faker
- **Status:** Selected, not built

## What it must do

- Create names, dates, addresses and other values in many languages.
- Follow a database's types and links.
- Hide personal details in a copied database.
- Repeat the same data from the same starting number.
- Produce edge cases such as empty, long and unusual text.

**It is finished when** a linked ten-table database fills with valid data, and the same setting gives the same data again.

## How it interacts with the system

- **Receives:** `dataset`, `text`, `project-files`
- **Produces:** `dataset`
- **Saves:** Recipes are project files. Generated data is temporary unless saved.
- **Limits and approvals:** Hiding real data needs a person to confirm which columns are personal.
- **Works with:** [Database client](../database-workbench/database-client.md), [Input and output testing](../test-lab/input-and-output-testing.md), [API client](../api-client-and-web-traffic-inspector/api-client.md)

## How it is used in a pipeline

Each run fills a fresh database from a recipe before the tests start, so runs cannot affect each other.

**The step passes when** the data satisfies every database rule and contains no original personal value.

```yaml
- type: custom
  name: test-data-generator
  exec: shopfloor tool test-data-generator generate
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Faker: usage](https://fakerjs.dev/guide/usage)
- [Tonic: what is synthetic data?](https://tonic.ai/guides/advanced-techniques-synthetic-test-data)

## Building notes for the QA workspace group

- **Possible building blocks:** Playwright, Appium, Maestro, pixelmatch, Allure, Cucumber
- **Do not write from scratch:** Browsers, phone emulators
- **What Shopfloor adds:** Manual, automated and AI test runs share one record, and a run can block a pipeline.
