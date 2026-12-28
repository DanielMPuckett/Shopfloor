# Motion graphics editor

Animates graphics on a timeline.

- **Group:** Image and motion editor, Design
- **Who uses it:** Designers, front-end developers
- **Existing products:** Adobe After Effects, Rive, Lottie
- **Status:** Selected, not built

## What it must do

- Animate shapes, text and pictures with key points on a timeline.
- Adjust speed with curves.
- Build states that react to clicks.
- Preview at full speed.
- Export Lottie, GIF, CSS and video.

**It is finished when** a button animation with three states plays the same in the editor and in a web page.

## How it interacts with the system

- **Receives:** `design`, `image`
- **Produces:** `video`, `image`, `project-files`
- **Saves:** Animations are text files in the project.
- **Limits and approvals:** Flashing is checked, because it can harm some viewers.
- **Works with:** [Vector illustrator](../image-and-motion-editor/vector-illustrator.md), [Video editor](../image-and-motion-editor/video-editor.md), [Prototype builder](../design-studio/prototype-builder.md)

## How it is used in a pipeline

A changed animation is exported, played in the real app and compared with approved frames.

**The step passes when** the file is small enough, plays smoothly and has a reduced-motion version.

```yaml
- type: custom
  name: motion-graphics-editor
  exec: shopfloor tool motion-graphics-editor export
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [After Effects: animation basics](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/animation-basics/animation-basics.html)
- [Lottie Creator: first animation](https://docs.lottiefiles.com/en/creator/02_quickstart/first-animation)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
