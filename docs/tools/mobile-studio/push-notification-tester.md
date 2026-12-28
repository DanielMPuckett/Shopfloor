# Push notification tester

Previews and tests phone notifications.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, QA testers
- **Existing products:** OneSignal, Firebase Cloud Messaging, Apple Push Notifications Console
- **Status:** Selected, not built

## What it must do

- Write a message and preview it on Android and iPhone.
- Send it to an emulator, a simulator or a real test phone, on Android and iPhone.
- Test pictures, buttons and links into the app.
- Show whether it arrived and why not.
- Save messages as repeatable tests.

**It is finished when** a test message arrives on an Android emulator, and tapping it opens the right screen. The same test passes on a real Android phone and a real iPhone.

## How it interacts with the system

- **Receives:** `app-build`, `text`, `secret-ref`
- **Produces:** `test-run`, `log`, `image`
- **Saves:** Test messages are project files. Phone addresses are kept locally.
- **Limits and approvals:** Sends only to registered test phones. Delivery to real phones passes through Apple's and Google's own systems, which cannot be replaced. This is an allowed exception to the rule that new tools use no outside service.
- **Works with:** [Phone emulator and simulator](../mobile-studio/phone-emulator-and-simulator.md), [Test runner](../test-lab/test-runner.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

The pipeline installs the app, sends each saved message and checks the screen that opens.

**The step passes when** every message arrives and opens the expected screen.

```yaml
- type: custom
  name: push-notification-tester
  exec: shopfloor tool push-notification-tester send-test
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Apple: Push Notification Console](https://developer.apple.com/documentation/usernotifications/testing-notifications-using-the-push-notification-console)
- [Firebase: messaging in Android apps](https://firebase.google.com/docs/cloud-messaging/android/first-message)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
