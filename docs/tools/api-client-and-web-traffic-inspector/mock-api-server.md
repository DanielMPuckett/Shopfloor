# Mock API server

Imitates an API that is not built or not available.

- **Group:** API client and web traffic inspector, Software engineering
- **Who uses it:** Developers, QA testers
- **Existing products:** Postman mock servers, WireMock, Prism
- **Status:** Selected, not built

## What it must do

- Start a pretend API from an OpenAPI file, recorded traffic or hand-written replies.
- Match requests by path, headers and body.
- Add delays, errors and changing replies.
- Validate each request against the description.
- Show which mock replies were never used.

**It is finished when** an app runs its full test suite against the mock with the real service turned off.

## How it interacts with the system

- **Receives:** `text`, `project-files`, `capture`
- **Produces:** `service`, `log`
- **Saves:** Mock rules are files in the project. Shopfloor gives each run its own port.
- **Limits and approvals:** Agents may start and edit mocks. They listen on this computer only.
- **Works with:** [API client](../api-client-and-web-traffic-inspector/api-client.md), [Test runner](../test-lab/test-runner.md), [Local cloud emulator](../containers-and-infrastructure/local-cloud-emulator.md)

## How it is used in a pipeline

A pipeline starts the mock on a free port, runs the browser tests, then replays an error case to prove the app handles it.

**The step passes when** all requests match the API description and all expected replies were used.

```yaml
- type: custom
  name: mock-api-server
  exec: shopfloor tool mock-api-server start
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [WireMock: stubbing](https://wiremock.org/docs/stubbing/)
- [WireMock: running standalone](https://wiremock.org/docs/standalone/java-jar/)

## Building notes for the API client and web traffic inspector group

- **Possible building blocks:** Mockttp, Scalar, Spectral, Prism
- **Do not write from scratch:** Weakness templates (Nuclei)
- **What Shopfloor adds:** One tool for what Postman and Burp Suite split in two; a finding becomes a test and a task.
