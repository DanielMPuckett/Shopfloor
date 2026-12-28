# Step guide and screen recorder

Records your screen and turns the steps into a guide.

- **Group:** Documentation studio, Technical writing
- **Who uses it:** Technical writers, support staff, QA testers
- **Existing products:** Loom, Scribe, Snagit
- **Status:** Selected, not built

## What it must do

- Record a screen, window or area with sound.
- Capture a picture and sentence for each click.
- Blur private areas.
- Trim and add arrows and captions.
- Export a guide, a GIF or a video.

**It is finished when** a ten-click task becomes a readable illustrated guide in under two minutes of editing.

## How it interacts with the system

- **Receives:** `service`, `text`
- **Produces:** `document`, `video`, `image`
- **Saves:** Recordings stay local until the user adds one to the project.
- **Limits and approvals:** Recording starts only by a person or an approved step, and always shows that it is on.
- **Works with:** [Test recorder](../qa-workspace/test-recorder.md), [Video editor](../image-and-motion-editor/video-editor.md), [Notes and wiki](../documentation-studio/notes-and-wiki.md)

## How it is used in a pipeline

A pipeline replays a recorded flow on the new version, retakes each picture and updates the guide.

**The step passes when** every step still works and every picture was retaken.

```yaml
- type: custom
  name: step-guide-and-screen-recorder
  exec: shopfloor tool step-guide-and-screen-recorder refresh
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Snagit: record a video](https://www.techsmith.com/learn/tutorials/snagit/how-to-capture-video/)
- [Camtasia: recorder introduction](https://www.techsmith.com/learn/tutorials/camtasia/camtasia-recorder/)

## Building notes for the Documentation studio group

- **Possible building blocks:** Tiptap, Scalar, Docusaurus, Vale, CSpell
- **Do not write from scratch:** Text editor core (Tiptap)
- **What Shopfloor adds:** Pages that describe changed code are flagged as out of date.
