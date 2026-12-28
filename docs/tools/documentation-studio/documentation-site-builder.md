# Documentation site builder

Turns pages in a repository into a searchable website.

- **Group:** Documentation studio, Technical writing
- **Who uses it:** Developers, technical writers
- **Existing products:** GitBook, Mintlify, Docusaurus, Read the Docs
- **Status:** Selected, not built

## What it must do

- Turn Markdown folders into a site with menus and search.
- Keep several versions.
- Show live components and code samples.
- Find broken links and samples that no longer run.
- Export plain files for any web host.

**It is finished when** the exported site works offline with search and no missing pages.

## How it interacts with the system

- **Receives:** `project-files`, `document`, `image`
- **Produces:** `project-files`, `document`
- **Saves:** Pages and settings are in the project. The built site is a run result.
- **Limits and approvals:** Putting the site on the internet is a separate approved step.
- **Works with:** [API reference builder](../documentation-studio/api-reference-builder.md), [Notes and wiki](../documentation-studio/notes-and-wiki.md), [Writing checker](../documentation-studio/writing-checker.md)

## How it is used in a pipeline

When code changes, a pipeline finds the pages that mention it, an agent updates them, and the site is rebuilt.

**The step passes when** the site builds with no broken link and every code sample runs.

```yaml
- type: custom
  name: documentation-site-builder
  exec: shopfloor tool documentation-site-builder build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Docusaurus: introduction](https://docusaurus.io/docs/)
- [Mintlify: quickstart](https://www.mintlify.com/docs/quickstart)
- [GitBook: quickstart](https://gitbook.com/docs/getting-started/quickstart)

## Building notes for the Documentation studio group

- **Possible building blocks:** Tiptap, Scalar, Docusaurus, Vale, CSpell
- **Do not write from scratch:** Text editor core (Tiptap)
- **What Shopfloor adds:** Pages that describe changed code are flagged as out of date.
