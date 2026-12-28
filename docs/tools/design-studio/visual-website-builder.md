# Visual website builder

Builds responsive web pages by dragging, and exports clean code.

- **Group:** Design studio, Design
- **Who uses it:** Designers, developers, small business owners
- **Existing products:** Webflow, Framer, GrapesJS
- **Status:** Selected, not built

## What it must do

- Build pages by dragging sections and elements.
- Edit layouts for each screen size.
- Manage repeating content such as posts and products.
- Use the project's own components.
- Produce readable HTML and CSS or framework code.

**It is finished when** a five-page site exports, builds and passes the accessibility and phone-size checks with no hand edits.

## How it interacts with the system

- **Receives:** `design`, `project-files`, `dataset`
- **Produces:** `project-files`, `image`
- **Saves:** Pages are code files in the project, so visual and code edits stay together.
- **Limits and approvals:** The builder writes only inside the page folders the project names.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Preview sites](../delivery-and-release/preview-sites.md), [Accessibility checker](../design-studio/accessibility-checker.md)

## How it is used in a pipeline

A person edits a page visually, and the pipeline builds it, checks it and starts a preview copy.

**The step passes when** the site builds, no link is broken, and each page works at phone and desktop width.

```yaml
- type: custom
  name: visual-website-builder
  exec: shopfloor tool visual-website-builder build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Framer: responsive sites without code](https://www.framer.com/blog/design-responsive-websites/)
- [Webflow: website builder](https://webflow.com/solutions/website-builder)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
