# Practice targets

Starts deliberately weak apps and machines to test against safely.

- **Group:** Safe sandbox, Used by every field
- **Who uses it:** Red team, Blue team, students
- **Existing products:** Hack The Box, TryHackMe, OWASP Juice Shop, DVWA
- **Status:** Selected, not built

## What it must do

- Offer a list of deliberately weak web apps, hosts and networks with their licenses.
- Start each one only on an isolated local network.
- Show the goal, difficulty and optional hints.
- Reset a target to its starting state.
- Record attempts so a person can review what worked.

**It is finished when** a target starts with no route to the internet or the home network, and resets cleanly after being broken.

## How it interacts with the system

- **Receives:** `text`
- **Produces:** `host`, `finding`
- **Saves:** Progress and attempts are saved in the local database. Targets are downloaded when first used.
- **Limits and approvals:** Targets never listen on an outside network address. No setting turns this off.
- **Works with:** [Web vulnerability scanner](../api-client-and-web-traffic-inspector/web-vulnerability-scanner.md), [Exploit validation](../security-engagement-workspace/exploit-validation.md), [Isolated run space](../safe-sandbox/isolated-run-space.md)

## How it is used in a pipeline

A pipeline starts a practice target, runs the Web vulnerability scanner against it, and compares the findings with the known answers.

**The step passes when** the scanner finds at least the agreed number of the target's known weaknesses.

```yaml
- type: custom
  name: practice-targets
  exec: shopfloor tool practice-targets start
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [OWASP Juice Shop companion guide](https://pwning.owasp-juice.shop/companion-guide/latest/introduction/README.html)
- [Running Juice Shop](https://pwning.owasp-juice.shop/companion-guide/latest/part1/running.html)

## Building notes for the Safe sandbox group

- **Possible building blocks:** sandbox-runtime, smolvm or Lima, QuickJS
- **Do not write from scratch:** The virtual machine layer
- **What Shopfloor adds:** The same sandbox serves AI agents, tests, malware analysis and practice targets.
