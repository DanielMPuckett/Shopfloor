# Template graphics maker

Makes social posts, slides and flyers from templates.

- **Group:** Image and motion editor, Design
- **Who uses it:** Everyone
- **Existing products:** Canva, Adobe Express
- **Status:** Selected, not built

## What it must do

- Offer original templates for posts, slides, flyers and cards.
- Apply saved brand colors, fonts and logos.
- Resize one design to many formats.
- Fill templates from a table.
- Export for screen and print.

**It is finished when** one design and a 20-row table give 20 correct pictures in three sizes.

## How it interacts with the system

- **Receives:** `dataset`, `image`, `text`, `design`
- **Produces:** `image`, `document`
- **Saves:** Templates and brand kits are in the shared library.
- **Limits and approvals:** Templates and stock art must be original or freely licensed, with the source recorded.
- **Works with:** [Page layout](../image-and-motion-editor/page-layout.md), [App store listing kit](../mobile-studio/app-store-listing-kit.md), [Design system manager](../design-studio/design-system-manager.md)

## How it is used in a pipeline

A release starts a pipeline that fills the announcement template and prepares pictures for a person to post.

**The step passes when** no text is cut off and all colors and fonts belong to the brand.

```yaml
- type: custom
  name: template-graphics-maker
  exec: shopfloor tool template-graphics-maker fill
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Canva: set up brand kits](https://www.canva.com/help/brand-kit/)
- [Canva: brand templates](https://www.canva.com/help/using-brand-templates/)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
