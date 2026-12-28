# Mobile app security checker

Finds unsafe storage, keys and permissions in an app file.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Red team, Blue team, mobile developers
- **Existing products:** MobSF, NowSecure, jadx, Frida
- **Status:** Selected, not built

## What it must do

- Open Android and iOS app files and list permissions, keys and unsafe settings.
- Check stored data and network safety.
- Watch a test build while it runs.
- Follow the OWASP mobile checks.
- Explain each fix with code.

**It is finished when** a deliberately weak practice app has its known problems found, and the fixed version passes.

## How it interacts with the system

- **Receives:** `app-build`, `binary`, `case`
- **Produces:** `finding`, `evidence`, `document`
- **Saves:** Findings join the shared list with the app version they belong to.
- **Limits and approvals:** Works on the user's own apps or apps in an authorized engagement. Running checks happen in an emulator.
- **Works with:** [Code security scanner](../code-and-dependency-security/code-security-scanner.md), [Disassembler and decompiler](../reverse-engineering-and-malware-analysis/disassembler-and-decompiler.md), [Web traffic inspector](../api-client-and-web-traffic-inspector/web-traffic-inspector.md)

## How it is used in a pipeline

Every release build is checked, and serious findings stop the release and return to the agent.

**The step passes when** no fixed key, unsafe storage or unprotected connection in the release file.

```yaml
- type: custom
  name: mobile-app-security-checker
  exec: shopfloor tool mobile-app-security-checker scan
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OWASP Mobile Application Security Testing Guide](https://mas.owasp.org/MASTG/)
- [MobSF](https://github.com/mobsf/mobile-security-framework-mobsf)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
