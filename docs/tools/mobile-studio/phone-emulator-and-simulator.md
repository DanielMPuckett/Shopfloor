# Phone emulator and simulator

Runs apps on pretend phones and tablets in many sizes and versions.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, QA testers
- **Existing products:** Android Emulator, iOS Simulator, Genymotion
- **Status:** Selected, not built

## What it must do

- Create Android phones and tablets in many sizes and versions.
- Control iPhone and iPad simulators, on this Mac or on the user's own Mac reached over SSH.
- Change location, language, theme, text size, battery and network.
- Save and restore a phone's state.
- Show several phones side by side.

**It is finished when** one app is shown on three Android sizes at once, and a saved state returns in seconds. On a Mac, the same app also runs on an iPhone and an iPad simulator.

## How it interacts with the system

- **Receives:** `app-build`
- **Produces:** `host`, `image`, `video`, `log`
- **Saves:** Phone settings are in the project. System images are large shared downloads.
- **Limits and approvals:** Apple's simulators run only on macOS. Without a Mac, the tool offers web preview and connected phones instead.
- **Works with:** [Mobile app workspace](../mobile-studio/mobile-app-workspace.md), [Browser and device testing](../qa-workspace/browser-and-device-testing.md), [Connected phone manager](../mobile-studio/connected-phone-manager.md)

## How it is used in a pipeline

The pipeline starts clean phones, installs the app, runs the tests on each size and closes them.

**The step passes when** the app starts on every required size and version without a crash.

```yaml
- type: custom
  name: phone-emulator-and-simulator
  exec: shopfloor tool phone-emulator-and-simulator run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Android Emulator](https://developer.android.com/studio/run/emulator)
- [Expo Simulators: get started](https://docs.expo.dev/eas/simulators/get-started/)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
