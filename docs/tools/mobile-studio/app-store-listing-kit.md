# App store listing kit

Makes store pictures and texts in every required size and language.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, designers
- **Existing products:** fastlane, AppFollow, Sensor Tower
- **Status:** Selected, not built

## What it must do

- Take store pictures on every required phone size and language.
- Add frames and captions from a template.
- Write titles and descriptions within each store's limits.
- Check for missing or oversized items.
- Compare two versions of a listing.

**It is finished when** one run creates a complete set of pictures and texts for two languages that both stores' rules accept.

## How it interacts with the system

- **Receives:** `app-build`, `text`, `design`
- **Produces:** `image`, `document`
- **Saves:** Texts and picture recipes are project files, so an update can remake them all.
- **Limits and approvals:** Pictures must show the real app. Search figures from paid services are not included, because they come from outside data.
- **Works with:** [Template graphics maker](../image-and-motion-editor/template-graphics-maker.md), [App store release manager](../mobile-studio/app-store-release-manager.md), [Visual comparison testing](../qa-workspace/visual-comparison-testing.md)

## How it is used in a pipeline

Before each release, the pipeline retakes the pictures from the new build and shows a person what changed.

**The step passes when** every required size, language and text is present and within its limit.

```yaml
- type: custom
  name: app-store-listing-kit
  exec: shopfloor tool app-store-listing-kit check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Apple: screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
- [Google Play: store listing best practices](https://support.google.com/googleplay/android-developer/answer/13393723?hl=en)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
