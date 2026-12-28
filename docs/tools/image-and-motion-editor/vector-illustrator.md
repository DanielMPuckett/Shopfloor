# Vector illustrator

Draws logos, icons and illustrations.

- **Group:** Image and motion editor, Design
- **Who uses it:** Designers
- **Existing products:** Adobe Illustrator, Affinity, Inkscape
- **Status:** Selected, not built

## What it must do

- Draw with pen, shape, pencil and text tools.
- Join, cut and combine shapes.
- Use gradients, patterns and brushes.
- Trace a picture into shapes.
- Import and export clean SVG and PDF.

**It is finished when** a logo drawn here opens in two other programs without visible change.

## How it interacts with the system

- **Receives:** `image`, `design`, `text`
- **Produces:** `image`, `design`
- **Saves:** Artwork is standard SVG in the project.
- **Limits and approvals:** Agents may draft icons. A person approves artwork that represents the brand.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Photo and image editor](../image-and-motion-editor/photo-and-image-editor.md), [Motion graphics editor](../image-and-motion-editor/motion-graphics-editor.md)

## How it is used in a pipeline

An icon set is drawn once, then the pipeline cleans it, checks it and exports every size and theme.

**The step passes when** each file is valid SVG with the right size and only approved colors.

```yaml
- type: custom
  name: vector-illustrator
  exec: shopfloor tool vector-illustrator export-set
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Illustrator: draw with the Pen tool](https://helpx.adobe.com/illustrator/using/tool-techniques/pen-tool.html)
- [Inkscape: advanced tutorial](https://inkscape.org/doc/tutorials/advanced/tutorial-advanced.html)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
