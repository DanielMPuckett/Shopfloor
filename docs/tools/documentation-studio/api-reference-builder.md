# API reference builder

Creates API pages with examples that run.

- **Group:** Documentation studio, Technical writing
- **Who uses it:** Developers, technical writers
- **Existing products:** ReadMe, Swagger UI, Redoc
- **Status:** Selected, not built

## What it must do

- Create pages from OpenAPI, GraphQL and code comments.
- Show working examples in several languages.
- Let readers try a call against a mock.
- Compare two versions and mark breaking changes.
- Point out missing descriptions.

**It is finished when** every endpoint in a sample API has a page whose example runs against the mock.

## How it interacts with the system

- **Receives:** `project-files`, `text`
- **Produces:** `document`, `finding`
- **Saves:** The API description in the project is the only source, so pages are never edited separately.
- **Limits and approvals:** Example keys are fake. Real keys are never placed in a page.
- **Works with:** [API client](../api-client-and-web-traffic-inspector/api-client.md), [Mock API server](../api-client-and-web-traffic-inspector/mock-api-server.md), [Documentation site builder](../documentation-studio/documentation-site-builder.md)

## How it is used in a pipeline

On each API change, the pipeline lists breaking changes, runs every example and rebuilds the pages.

**The step passes when** all examples run and no breaking change is unmarked.

```yaml
- type: custom
  name: api-reference-builder
  exec: shopfloor tool api-reference-builder check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [ReadMe: quickstart](https://docs.readme.com/main/docs/quickstart)
- [Scalar: documenting an API with OpenAPI](https://scalar.com/learn/openapi/openapi-documentation)

## Building notes for the Documentation studio group

- **Possible building blocks:** Tiptap, Scalar, Docusaurus, Vale, CSpell
- **Do not write from scratch:** Text editor core (Tiptap)
- **What Shopfloor adds:** Pages that describe changed code are flagged as out of date.
