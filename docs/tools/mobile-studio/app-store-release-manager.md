# App store release manager

Checks, uploads and gradually releases apps to the stores.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, product owners
- **Existing products:** App Store Connect, Google Play Console, TestFlight
- **Status:** Selected, not built

## What it must do

- Prepare a release for Google Play and the App Store in one place.
- Check common reasons for refusal first.
- Manage testers and test tracks.
- Release to a small share of users and pause.
- Show review status and messages.

**It is finished when** one build reaches an internal test track in both stores with its notes and pictures.

## How it interacts with the system

- **Receives:** `app-build`, `document`, `image`, `secret-ref`
- **Produces:** `service`, `task`, `document`
- **Saves:** Release settings and texts are in the project. Store keys are in the vault.
- **Limits and approvals:** Uploading and releasing each pause for a person. This tool has to talk to Apple and Google, because only they run the stores. This needs a decision, because it is an exception to the rule that new tools use no outside service.
- **Works with:** [App build and signing manager](../mobile-studio/app-build-and-signing-manager.md), [App store listing kit](../mobile-studio/app-store-listing-kit.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md)

## How it is used in a pipeline

After approval, the pipeline uploads the build to testers, waits for the crash check, and asks again before the public release.

**The step passes when** the store accepted the build and crashes stay below the limit during the small release.

```yaml
- type: custom
  name: app-store-release-manager
  exec: shopfloor tool app-store-release-manager submit
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Google Play: prepare and roll out a release](https://support.google.com/googleplay/android-developer/answer/9859348?hl=en)
- [Google Play: staged rollouts](https://support.google.com/googleplay/android-developer/answer/6346149?hl=en)
- [Apple: get started with TestFlight](https://developer.apple.com/videos/play/tech-talks/110343/)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
