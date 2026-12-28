# Mobile crash reporter

Collects crashes from phones and points to the line of code.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers
- **Existing products:** Firebase Crashlytics, Sentry, Bugsnag
- **Status:** Selected, not built

## What it must do

- Record crashes and freezes from the user's own apps.
- Turn raw addresses into code lines.
- Group by cause, phone and version.
- Show the steps before the crash.
- Keep reports on the phone until a connection returns.

**It is finished when** a planted crash in a release build shows the right file and line.

## How it interacts with the system

- **Receives:** `app-build`, `log`, `service`
- **Produces:** `alert`, `finding`, `task`
- **Saves:** Reports go to the user's own server. The files needed to read them are saved with each build.
- **Limits and approvals:** App users can refuse reporting. Personal data is removed on the phone before sending.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Error tracker](../delivery-and-release/error-tracker.md), [App build and signing manager](../mobile-studio/app-build-and-signing-manager.md), [Over-the-air updater](../mobile-studio/over-the-air-updater.md)

## How it is used in a pipeline

A new crash group starts a pipeline that reproduces it on an emulator, fixes it and links the fix.

**The step passes when** the share of sessions without a crash stays above the limit.

```yaml
- type: custom
  name: mobile-crash-reporter
  exec: shopfloor tool mobile-crash-reporter check-release
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Firebase Crashlytics](https://firebase.google.com/docs/crashlytics)
- [Crashlytics: readable crash reports](https://firebase.google.com/docs/crashlytics/ios/get-deobfuscated-reports)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
