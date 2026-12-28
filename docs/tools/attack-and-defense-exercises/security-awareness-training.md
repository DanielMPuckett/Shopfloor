# Security awareness training

Runs consented practice phishing and short lessons.

- **Group:** Attack and defense exercises, Cyber security
- **Who uses it:** IT staff, Blue team
- **Existing products:** KnowBe4, Proofpoint, Gophish
- **Status:** Selected, not built

## What it must do

- Provide short lessons and quizzes.
- Create clearly marked practice messages.
- Send only to people who agreed or whose employer approved.
- Show group results and avoid shaming individuals.
- Give immediate teaching after a click.

**It is finished when** a practice round with test accounts shows group results, and no typed password is ever stored.

## How it interacts with the system

- **Receives:** `text`, `dataset`
- **Produces:** `document`, `dataset`, `task`
- **Saves:** Results are local and are deleted after a period the user sets.
- **Limits and approvals:** Every send needs a person. Pages never collect passwords, and messages do not imitate real companies.
- **Works with:** [Email catcher](../local-services/email-catcher.md), [Incident response playbooks](../detection-and-log-analysis/incident-response-playbooks.md), [Compliance evidence tracker](../code-and-dependency-security/compliance-evidence-tracker.md)

## How it is used in a pipeline

A person approves the message and list, the round runs, and those who clicked receive a short lesson.

**The step passes when** written approval is on file and every recipient is on the approved list.

```yaml
- type: custom
  name: security-awareness-training
  exec: shopfloor tool security-awareness-training check-approval
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [KnowBe4: set up a baseline test](https://support.knowbe4.com/hc/en-us/articles/115010347968-Best-Practices-Guide-Set-Up-a-Baseline-Test)
- [KnowBe4: ongoing phishing tests](https://support.knowbe4.com/hc/en-us/articles/115010417528-Set-Up-an-Ongoing-Phishing-Test)

## Building notes for the Attack and defense exercises group

- **Possible building blocks:** MITRE ATT&CK data, Atomic Red Team
- **Do not write from scratch:** Attack test library (Atomic Red Team)
- **What Shopfloor adds:** Red actions and Blue alerts share one timeline.
