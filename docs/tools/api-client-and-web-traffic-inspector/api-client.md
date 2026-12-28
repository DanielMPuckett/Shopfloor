# API client

Sends, saves and organizes API requests, with environments and automatic checks.

- **Group:** API client and web traffic inspector, Software engineering
- **Who uses it:** Developers, QA testers
- **Existing products:** Postman, Insomnia, Bruno, Hoppscotch
- **Status:** Selected, not built

## What it must do

- Send HTTP, GraphQL, WebSocket and gRPC requests.
- Organize requests in folders with shared variables and environments.
- Add checks on status, headers, body and time.
- Import OpenAPI, Postman, Bruno and cURL.
- Keep a history and compare two responses.

**It is finished when** an imported Postman collection runs with its variables, and its checks give the same results.

## How it interacts with the system

- **Receives:** `text`, `project-files`, `secret-ref`
- **Produces:** `test-run`, `text`, `evidence`
- **Saves:** Requests are readable files in the project. Keys are references to the vault, never text in the file.
- **Limits and approvals:** Agents may call local addresses. Calling any other address follows the project's allowed list.
- **Works with:** [Mock API server](../api-client-and-web-traffic-inspector/mock-api-server.md), [Web traffic inspector](../api-client-and-web-traffic-inspector/web-traffic-inspector.md), [API reference builder](../documentation-studio/api-reference-builder.md)

## How it is used in a pipeline

After an agent changes an endpoint, the saved requests run against the project's dev server and the failing response goes back to the agent.

**The step passes when** every saved check in the chosen folder passes.

```yaml
- type: custom
  name: api-client
  exec: shopfloor tool api-client run-collection
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Using Postman](https://learning.postman.com/docs/use/overview)
- [Postman environments](https://learning.postman.com/docs/use/send-requests/variables/managing-environments)

## Building notes for the API client and web traffic inspector group

- **Possible building blocks:** Mockttp, Scalar, Spectral, Prism
- **Do not write from scratch:** Weakness templates (Nuclei)
- **What Shopfloor adds:** One tool for what Postman and Burp Suite split in two; a finding becomes a test and a task.
