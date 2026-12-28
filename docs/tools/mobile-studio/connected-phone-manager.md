# Connected phone manager

Shows, controls and installs apps on a real phone from the desktop.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, QA testers
- **Existing products:** scrcpy, Vysor, Android Studio
- **Status:** Selected, not built

## What it must do

- Find Android phones and iPhones over USB and local Wi-Fi.
- Show and control an Android screen on the desktop.
- Install, start and remove apps on both.
- Browse logs and app files.
- Take pictures and recordings.

**It is finished when** a connected Android phone can be controlled, and an app installed, on all three systems. An app can also be installed and started on a connected iPhone, and its log read.

## How it interacts with the system

- **Receives:** `app-build`, `host`
- **Produces:** `host`, `image`, `video`, `log`
- **Saves:** Known phones are in a local list. Recordings are saved only when asked.
- **Limits and approvals:** The phone's owner must accept the connection. Reading personal files on the phone is not part of the tool. iPhone support is smaller because of Apple's limits: the app must be signed for that phone, and Developer Mode must be on.
- **Works with:** [Phone emulator and simulator](../mobile-studio/phone-emulator-and-simulator.md), [Mobile performance profiler](../mobile-studio/mobile-performance-profiler.md), [Browser and device testing](../qa-workspace/browser-and-device-testing.md)

## How it is used in a pipeline

After the emulator tests, the pipeline waits for a connected phone, installs the build and runs a short real-device check.

**The step passes when** the app installs, opens and stays running on the phone.

```yaml
- type: custom
  name: connected-phone-manager
  exec: shopfloor tool connected-phone-manager install
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [scrcpy FAQ](https://github.com/Genymobile/scrcpy/blob/master/FAQ.md)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
