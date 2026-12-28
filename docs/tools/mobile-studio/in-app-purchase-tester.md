# In-app purchase tester

Tests purchases and subscriptions without real money.

- **Group:** Mobile studio, Mobile development
- **Who uses it:** Mobile developers, QA testers
- **Existing products:** RevenueCat, StoreKit Testing, Adapty
- **Status:** Selected, not built

## What it must do

- Imitate products, prices and subscriptions without the store.
- Test success, refusal, refund, renewal and expiry.
- Speed up time to test a yearly renewal.
- Check receipts on the user's own server.
- Run the same tests in Apple's and Google's own test modes, with test accounts on a real phone.

**It is finished when** a subscription is bought, renewed, refunded and expired in one automated test. The same purchase then works in both stores' test modes.

## How it interacts with the system

- **Receives:** `app-build`, `project-files`, `secret-ref`
- **Produces:** `test-run`, `service`, `log`
- **Saves:** The product list and test stories are project files. Test account details are in the vault.
- **Limits and approvals:** No real money is ever used. The stores' own test modes are a separate step that a person approves. Connecting to Apple and Google for it is an allowed exception to the rule that new tools use no outside service.
- **Works with:** [Mock API server](../api-client-and-web-traffic-inspector/mock-api-server.md), [Test runner](../test-lab/test-runner.md), [App store release manager](../mobile-studio/app-store-release-manager.md)

## How it is used in a pipeline

Every change to the payment screen runs all purchase stories, including a lost connection halfway.

**The step passes when** the app unlocks and locks the right features in every story.

```yaml
- type: custom
  name: in-app-purchase-tester
  exec: shopfloor tool in-app-purchase-tester run-stories
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Apple: testing with Xcode and the sandbox](https://developer.apple.com/documentation/storekit/testing-at-all-stages-of-development-with-xcode-and-the-sandbox)
- [Apple: sandbox testing overview](https://developer.apple.com/help/app-store-connect/test-in-app-purchases/overview-of-testing-in-sandbox/)

## Building notes for the Mobile studio group

- **Possible building blocks:** Expo, React Native, Flutter, Android command line tools, scrcpy, Maestro, Perfetto, fastlane
- **Do not write from scratch:** Compilers, phone emulators and the signing tools from Apple and Google
- **What Shopfloor adds:** Design, build, phone tests, signing and crash reports are steps in one pipeline.
