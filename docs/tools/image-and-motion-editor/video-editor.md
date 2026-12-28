# Video editor

Cuts and exports video and sound.

- **Group:** Image and motion editor, Design
- **Who uses it:** Content creators, technical writers
- **Existing products:** Adobe Premiere Pro, DaVinci Resolve, Shotcut
- **Status:** Selected, not built

## What it must do

- Cut, move and join clips on several tracks.
- Add titles, captions, transitions and sound levels.
- Edit by deleting words from the transcript.
- Keep quick previews of large files.
- Export common sizes.

**It is finished when** a ten-minute screen recording is cut, captioned and exported with sound in step.

## How it interacts with the system

- **Receives:** `video`, `image`, `text`
- **Produces:** `video`, `document`
- **Saves:** The project stores the cut list. Large clips stay where they are.
- **Limits and approvals:** Original clips are never changed. Some video formats need licenses, so the export list shows what is included.
- **Works with:** [Step guide and screen recorder](../documentation-studio/step-guide-and-screen-recorder.md), [Motion graphics editor](../image-and-motion-editor/motion-graphics-editor.md), [Local AI model runner](../code-workspace/local-ai-model-runner.md)

## How it is used in a pipeline

A new feature recording is trimmed of silence, captioned by a local model and given to a person to finish.

**The step passes when** captions exist, sound is within limits and the length is right.

```yaml
- type: custom
  name: video-editor
  exec: shopfloor tool video-editor render
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Kdenlive: quick start](https://docs.kdenlive.org/en/getting_started/quickstart.html)
- [Premiere: video editing basics](https://helpx.adobe.com/premiere-pro/using/video-editing-basics.html)

## Building notes for the Image and motion editor group

- **Possible building blocks:** sharp, ag-psd, Lottie, Theatre.js
- **Do not write from scratch:** Video codecs (FFmpeg)
- **What Shopfloor adds:** Assets stay linked to the designs and docs that use them.
