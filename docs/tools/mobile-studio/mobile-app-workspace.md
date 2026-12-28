# Mobile app workspace

Creates, runs and edits phone apps, with changes shown at once.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers
- **Existing products:** Android Studio, Xcode, Expo
- **Status:** Selected, not built

## What it must do

- Create and open React Native, Expo, Flutter, Android and iOS projects.
- Check that the computer has the right tools and explain what is missing.
- Build and run with changes appearing at once.
- Manage packages, permissions, icons and app settings.
- Say plainly which steps need a Mac.

**It is finished when** a new Expo app and an existing Android app both open, build and run from the same screen.

## How it interacts with the system

- **Receives:** `project-files`, `design`, `text`
- **Produces:** `app-build`, `project-files`, `log`
- **Saves:** App code and settings stay in the normal project files, so other editors still work.
- **Limits and approvals:** Agents may change code. Adding a new phone permission to an app needs a person.
- **Works with:** [Phone emulator and simulator](../mobile-studio/phone-emulator-and-simulator.md), [App build and signing manager](../mobile-studio/app-build-and-signing-manager.md), [Code editor](../code-workspace/code-editor.md)

## How it is used in a pipeline

An agent builds a screen from a design, the app starts on an emulator, and the test flow runs on it.

**The step passes when** the app builds for every platform the project lists, without errors.

```yaml
- type: custom
  name: mobile-app-workspace
  exec: shopfloor tool mobile-app-workspace build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Expo: create your first app](https://docs.expo.dev/tutorial/create-your-first-app/)
- [Android: create your first app](https://developer.android.com/training/basics/firstapp/creating-project.html)
- [React Native: get started](https://reactnative.dev/docs/environment-setup)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
