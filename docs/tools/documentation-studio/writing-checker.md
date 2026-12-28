# Writing checker

Checks grammar, spelling, tone and a style guide.

- **Group:** Documentation studio, Technical writing
- **Who uses it:** Technical writers, everyone
- **Existing products:** Grammarly, LanguageTool, Vale
- **Status:** Selected, not built

## What it must do

- Check spelling and grammar offline.
- Apply a style guide the user can edit.
- Flag jargon, long sentences and unclear words.
- Leave code and names alone.
- Explain each suggestion.

**It is finished when** a page with planted mistakes has them found, and its code blocks are untouched.

## How it interacts with the system

- **Receives:** `document`, `text`, `project-files`
- **Produces:** `finding`, `document`
- **Saves:** The style guide and word list are project files.
- **Limits and approvals:** Text stays on the computer unless the user chooses a cloud AI provider for that step.
- **Works with:** [Notes and wiki](../documentation-studio/notes-and-wiki.md), [Documentation site builder](../documentation-studio/documentation-site-builder.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md)

## How it is used in a pipeline

Every changed page is checked, an agent fixes clear mistakes and a person decides on matters of style.

**The step passes when** no spelling error and no broken must-follow style rule.

```yaml
- type: custom
  name: writing-checker
  exec: shopfloor tool writing-checker check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Vale: setting up](https://vale.sh/blog/onboard)
- [Vale: linting the four kinds of documentation](https://vale.sh/blog/diataxis)

## Building notes for the Documentation studio group

- **Possible building blocks:** Tiptap, Scalar, Docusaurus, Vale, CSpell
- **Do not write from scratch:** Text editor core (Tiptap)
- **What Shopfloor adds:** Pages that describe changed code are flagged as out of date.
