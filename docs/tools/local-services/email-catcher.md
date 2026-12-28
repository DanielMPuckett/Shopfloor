# Email catcher

Catches test emails so none reach real people.

- **Group:** Local services, IT
- **Who uses it:** Developers, QA testers
- **Existing products:** Mailtrap, Mailpit
- **Status:** Selected, not built

## What it must do

- Accept all mail from an app and deliver none.
- Show each message as text, web page and source.
- Check links, sender and spam signs.
- Preview on phone and desktop sizes.
- Let tests read messages.

**It is finished when** a test reads the sign-up email and follows its link, and no real address receives anything.

## How it interacts with the system

- **Receives:** `service`
- **Produces:** `document`, `test-run`, `image`
- **Saves:** Messages are temporary and belong to a run.
- **Limits and approvals:** It cannot send mail onward, so test data cannot reach real people.
- **Works with:** [Test runner](../test-lab/test-runner.md), [Sign-in server](../local-services/sign-in-server.md), [Security awareness training](../attack-and-defense-exercises/security-awareness-training.md)

## How it is used in a pipeline

The browser test signs up, reads the code from the caught email and finishes the sign-up.

**The step passes when** the expected message arrives with working links.

```yaml
- type: custom
  name: email-catcher
  exec: shopfloor tool email-catcher expect
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Mailpit](https://mailpit.axllent.org/about/)
- [Mailtrap: email sandbox overview](https://docs.mailtrap.io/email-sandbox/overview)

## Building notes for the Local services group

- **Possible building blocks:** Caddy, SeaweedFS, Keycloak, restic
- **Do not write from scratch:** Servers and backup encryption
- **What Shopfloor adds:** A project declares the services it needs and gets fresh ones for each run.
