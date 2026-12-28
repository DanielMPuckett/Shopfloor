# Over-the-air updater

Sends small fixes to installed apps without a new store release.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers
- **Existing products:** EAS Update, Shorebird
- **Status:** Selected, not built

## What it must do

- Send code and picture updates for frameworks that allow it.
- Match each update to the app versions it fits.
- Release to a share of users.
- Go back when errors rise.
- Refuse changes that need a new store release.

**It is finished when** a test app receives an update, then returns to the old one after a planted crash.

## How it interacts with the system

- **Receives:** `project-files`, `app-build`
- **Produces:** `app-build`, `service`, `log`
- **Saves:** Updates are signed files on the user's own server.
- **Limits and approvals:** Public updates need a person. The stores limit what such an update may change, so the rules are checked before each release.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Feature flags](../delivery-and-release/feature-flags.md), [Mobile crash reporter](../mobile-studio/mobile-crash-reporter.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

A small fix is tested, sent to 10 percent of users and extended only if crashes stay low.

**The step passes when** the update fits the installed version and crashes did not rise.

```yaml
- type: custom
  name: over-the-air-updater
  exec: shopfloor tool over-the-air-updater release
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [EAS Update](https://docs.expo.dev/eas-update/)
- [EAS Update: rollbacks](https://docs.expo.dev/eas-update/rollbacks/)
- [Shorebird: code push overview](https://docs.shorebird.dev/code-push/)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
