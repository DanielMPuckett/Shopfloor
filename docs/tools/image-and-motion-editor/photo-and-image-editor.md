# Photo and image editor

Edits images with layers, masks and adjustments.

- **Group:** Image and motion editor, Design
- **Who uses it:** Designers, content creators
- **Existing products:** Adobe Photoshop, Affinity, GIMP
- **Status:** Selected, not built

## What it must do

- Work with layers, masks, selections and adjustment layers.
- Crop, retouch and correct color without losing the original.
- Open PSD, PNG, JPEG, WebP and RAW where possible.
- Save actions for many files.
- Export the right size and quality.

**It is finished when** a layered PSD opens with its layers and masks, and 100 pictures can be processed with one saved action.

## How it interacts with the system

- **Receives:** `image`, `text`
- **Produces:** `image`
- **Saves:** Edits are saved as steps next to the original picture.
- **Limits and approvals:** Originals are never overwritten. Pictures changed by AI are labeled.
- **Works with:** [Vector illustrator](../image-and-motion-editor/vector-illustrator.md), [Template graphics maker](../image-and-motion-editor/template-graphics-maker.md), [Interface designer](../design-studio/interface-designer.md)

## How it is used in a pipeline

New product photos are cropped, corrected and exported in every size the site needs.

**The step passes when** every picture has the right size, format and file weight.

```yaml
- type: custom
  name: photo-and-image-editor
  exec: shopfloor tool photo-and-image-editor batch
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Photoshop: layer masks](https://helpx.adobe.com/photoshop/using/editing-layer-masks.html)
- [Photoshop: targeted adjustments](https://helpx.adobe.com/photoshop/desktop/create-manage-layers/color-adjustment-fill-layers/use-layer-masks-to-target-adjustment-or-fill-layers.html)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
