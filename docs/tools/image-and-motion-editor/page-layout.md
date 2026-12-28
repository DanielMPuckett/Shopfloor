# Page layout

Lays out brochures, books and manuals for print.

- **Group:** Image and motion editor, Design
- **Who uses it:** Designers, technical writers
- **Existing products:** Adobe InDesign, Scribus, Affinity
- **Status:** Selected, not built

## What it must do

- Lay out many pages with master pages and linked text.
- Use paragraph and character styles.
- Add contents, page numbers and references.
- Check fonts, picture quality and margins.
- Export print-ready PDF.

**It is finished when** a 40-page manual with contents exports to a PDF that a print shop's checker accepts.

## How it interacts with the system

- **Receives:** `document`, `image`, `text`
- **Produces:** `document`, `image`
- **Saves:** Layouts are project files that link to their text and pictures.
- **Limits and approvals:** Agents may update text in a layout. Moving designed elements needs approval.
- **Works with:** [Report builder](../notebooks-and-reports/report-builder.md), [Vector illustrator](../image-and-motion-editor/vector-illustrator.md), [Template graphics maker](../image-and-motion-editor/template-graphics-maker.md)

## How it is used in a pipeline

When the manual's text changes, the pipeline fills the layout again, checks for overflow and shows changed pages.

**The step passes when** no overflowing text, missing font or low-quality picture.

```yaml
- type: custom
  name: page-layout
  exec: shopfloor tool page-layout preflight
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [InDesign: text frames](https://helpx.adobe.com/indesign/using/creating-text-text-frames.html)
- [Scribus: get started](https://wiki.scribus.net/canvas/Get_Started_With_Scribus:4)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
