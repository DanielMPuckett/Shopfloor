# Notes and wiki

Links pages, notes and decisions in local files.

- **Group:** Documentation studio, Technical writing
- **Who uses it:** Everyone
- **Existing products:** Notion, Confluence, Obsidian
- **Status:** Selected, not built

## What it must do

- Write pages with headings, tables, images and embedded tools.
- Link pages both ways and show what links here.
- Search everything instantly.
- Offer templates and page history.
- Import Markdown, Notion and Obsidian folders.

**It is finished when** a 2,000-page folder imports with its links working and searches in under a second.

## How it interacts with the system

- **Receives:** `text`, `image`, `project-files`
- **Produces:** `document`, `task`
- **Saves:** Pages are Markdown files in a folder the user chooses.
- **Limits and approvals:** Agents may add pages. Editing a person's page shows the change for approval.
- **Works with:** [Documentation site builder](../documentation-studio/documentation-site-builder.md), [Whiteboard](../diagrams-and-wireframes/whiteboard.md), [Writing checker](../documentation-studio/writing-checker.md)

## How it is used in a pipeline

A finished run writes a decision page with the reason and links, and later agents read it before starting.

**The step passes when** every page link works and required sections are present.

```yaml
- type: custom
  name: notes-and-wiki
  exec: shopfloor tool notes-and-wiki check-links
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Notion: intro to databases](https://www.notion.com/help/intro-to-databases)
- [Obsidian: link notes](https://help.obsidian.md/Getting+started/Link+notes)

## Building notes for the Documentation studio group

- **Possible building blocks:** Tiptap, Scalar, Docusaurus, Vale, CSpell
- **Do not write from scratch:** Text editor core (Tiptap)
- **What Shopfloor adds:** Pages that describe changed code are flagged as out of date.
