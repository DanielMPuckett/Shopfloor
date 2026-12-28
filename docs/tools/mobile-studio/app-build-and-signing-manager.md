# App build and signing manager

Builds and signs release files and looks after the keys.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, DevOps engineers
- **Existing products:** fastlane, EAS Build, Codemagic, Bitrise
- **Status:** Selected, not built

## What it must do

- Build release files for Android and, on a Mac, for iOS.
- Create, store and renew signing keys and profiles.
- Keep development, test and release versions apart.
- Raise version numbers correctly.
- Explain signing errors in plain words.

**It is finished when** a signed Android release file is accepted by the store's checker, and a signed iOS file installs through TestFlight.

## How it interacts with the system

- **Receives:** `project-files`, `secret-ref`
- **Produces:** `app-build`, `evidence`, `log`
- **Saves:** Keys are in the vault with an encrypted backup. Build settings are in the project.
- **Limits and approvals:** Using a release key asks a person. Building for iPhone needs Apple's tools on a Mac, which can be the user's own Mac reached over SSH.
- **Works with:** [Encryption and certificate toolkit](../code-and-dependency-security/encryption-and-certificate-toolkit.md), [App store release manager](../mobile-studio/app-store-release-manager.md), [Mobile app workspace](../mobile-studio/mobile-app-workspace.md)

## How it is used in a pipeline

The pipeline builds both versions, signs them, checks the signatures and passes them to the release step.

**The step passes when** each file is signed with the right key and has a new version number.

```yaml
- type: custom
  name: app-build-and-signing-manager
  exec: shopfloor tool app-build-and-signing-manager build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Expo: app credentials](https://docs.expo.dev/app-signing/app-credentials/)
- [Android: prepare your app for release](https://developer.android.com/studio/publish/preparing)
- [fastlane: get certificates](https://docs.fastlane.tools/actions/get_certificates/)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
