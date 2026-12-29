# Security policy

## Report a problem

Please don't open a public issue for a security problem. Use
[Report a vulnerability](https://github.com/DanielMPuckett/Shopfloor/security/advisories/new)
instead. Only you and the maintainers can see the report.

It helps to say:
- what someone could do with the problem
- the steps to make it happen
- your Shopfloor version and operating system

Leave out real keys, passwords and other people's data.

## What to expect

- An answer within 5 business days.
- For a critical or high problem, a fix or a plan within 30 days. Others are fixed in a normal
  release.
- A public advisory once the fix is released, with credit to you if you want it.

Shopfloor is maintained in spare time and has no paid bounties.

## Versions

Only the newest version gets security fixes.

## What counts

Problems in Shopfloor itself, for example:
- a key that is stored or sent where it shouldn't be
- a project, course or web page that runs a command without the person's agreement
- an agent that gets more access than
  [its permissions](docs/adr/ADR-016-agent-permissions.md) say
- a way to more rights on the computer

Problems in an AI provider's service, or in the code of your own project, are not Shopfloor's to
fix. If you aren't sure, report it here anyway.
