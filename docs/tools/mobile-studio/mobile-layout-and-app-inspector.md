# Mobile layout and app inspector

Shows how a running screen is built, with its data and network calls.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, designers
- **Existing products:** Layout Inspector, Flutter DevTools, React Native DevTools
- **Status:** Selected, not built

## What it must do

- Show the app's screen as a tree of elements.
- Select an element to see its size, style and code.
- Change values live.
- View network calls, storage and state.
- Check touch size, labels and large text.

**It is finished when** picking a button on the phone opens the code line that made it.

## How it interacts with the system

- **Receives:** `app-build`, `host`
- **Produces:** `design`, `finding`, `image`
- **Saves:** Inspection data is temporary. Saved snapshots belong to a run.
- **Limits and approvals:** Works on development builds of the user's own apps.
- **Works with:** [Design handoff](../design-studio/design-handoff.md), [Accessibility checker](../design-studio/accessibility-checker.md), [Mobile app workspace](../mobile-studio/mobile-app-workspace.md)

## How it is used in a pipeline

When a screen differs from its design, the inspector gives the agent the exact element and values that differ.

**The step passes when** no overlapping element, missing label or touch area below the minimum.

```yaml
- type: custom
  name: mobile-layout-and-app-inspector
  exec: shopfloor tool mobile-layout-and-app-inspector check-layout
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Android: Layout Inspector](https://developer.android.com/studio/debug/layout-inspector)
- [Flutter: DevTools](https://docs.flutter.dev/learn/pathway/tutorial/devtools)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
