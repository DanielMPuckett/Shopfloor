# Mobile performance profiler

Measures start time, smoothness, memory and battery use.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers
- **Existing products:** Xcode Instruments, Android Profiler, Perfetto
- **Status:** Selected, not built

## What it must do

- Measure start time, smoothness, memory, battery and data use.
- Record a trace and mark slow frames.
- Link a slow part to its code.
- Compare two builds on the same phone.
- Test on a slow phone profile.

**It is finished when** a planted slow list is found, and the fixed build shows a measured improvement.

## How it interacts with the system

- **Receives:** `app-build`, `host`
- **Produces:** `metric`, `finding`, `evidence`
- **Saves:** Measurements are kept per phone and build, because numbers from different phones cannot be compared.
- **Limits and approvals:** Final numbers should come from a real phone. The report says when they came from an emulator.
- **Works with:** [Debugger and profiler](../test-lab/debugger-and-profiler.md), [Connected phone manager](../mobile-studio/connected-phone-manager.md), [Mobile crash reporter](../mobile-studio/mobile-crash-reporter.md)

## How it is used in a pipeline

Each release candidate is measured on the same phone and compared with the last release.

**The step passes when** start time, dropped frames and memory stay within the limits.

```yaml
- type: custom
  name: mobile-performance-profiler
  exec: shopfloor tool mobile-performance-profiler profile
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Perfetto: what it is](https://perfetto.dev/docs/)
- [Android: measuring app performance](https://developer.android.com/topic/performance/measuring-performance)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
