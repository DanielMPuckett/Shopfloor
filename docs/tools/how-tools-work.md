# How tools work in Shopfloor

Every tool follows the rules on this page, so each tool's own file covers only what is different about it.

## Where a tool appears

- **As a screen.** A person opens the tool and works in it directly. No AI is needed.
- **As a pipeline step.** The tool runs one action, records a result and passes items to the next step.
- **As a tool for an agent.** An agent step can use it only when the step's `mcp_servers` list names it. This is how agents already get the Shopfloor terminal.

All three use the same code and the same saved data. A person can take over an agent's work at any step.

## What passes between tools

Steps are joined through typed ports. Shopfloor refuses to join two ports whose types do not match. The type system already accepts custom type names, so new types need no change to its format. The new names below are proposals.

| Type            | What it holds                                  | Exists today |
| --------------- | ---------------------------------------------- | ------------ |
| `text`          | Plain text, prompts and decoded values         | Yes          |
| `image`         | Pictures and screenshots                       | Yes          |
| `pr`            | A pull request or local change                 | Yes          |
| `project-files` | Files in the project or the run's worktree     | New          |
| `document`      | Pages, reports and filled templates            | New          |
| `task`          | An entry for the Board                         | New          |
| `diagram`       | Flowcharts, maps and network drawings          | New          |
| `design`        | Screens, components and prototypes             | New          |
| `video`         | Recordings and animations                      | New          |
| `circuit`       | A schematic with its parts and connections     | New          |
| `board`         | A circuit board layout                         | New          |
| `logic-design`  | Gates or hardware code                         | New          |
| `firmware`      | A built file for a chip or device              | New          |
| `waveform`      | Signals over time or frequency                 | New          |
| `capture`       | Recorded network, web or bus traffic           | New          |
| `service`       | A running app or server with its address       | New          |
| `host`          | A computer, phone, board or other device       | New          |
| `log`           | Text output and events with times              | New          |
| `metric`        | Named measurements over time                   | New          |
| `alert`         | Something that needs attention                 | New          |
| `test-run`      | Recorded test results                          | New          |
| `finding`       | A problem with severity, place and proof       | New          |
| `evidence`      | Proof with its source, time and hash           | New          |
| `case`          | An engagement or investigation with its rules  | New          |
| `dataset`       | Tables and structured data                     | New          |
| `model`         | An AI or 3D model                              | New          |
| `package`       | A library, container image or release file set | New          |
| `app-build`     | A built app                                    | New          |
| `binary`        | A compiled program or unknown file             | New          |
| `infra-plan`    | Planned infrastructure changes                 | New          |
| `secret-ref`    | The name of a secret, never its value          | New          |

## How a step passes or fails

A pipeline rule may read only a recorded result: a grade, an exit code or a check. It never reads an agent's claim that something worked. So each tool action must:

1. End with exit code 0 when its check passes, and another code when it fails.
2. Save the measured result, so a person can see why.
3. Return the items it made on its output port.

Rules can branch to another step, loop back with a maximum number of tries, take a fallback path, or ask a person. A rule can be locked, overridable or recommended.

The example in each file uses the `custom` step, which exists today. The `shopfloor tool <name> <action>` command it calls is a proposal. The action names are proposals too.

## Where things are saved

| What                                             | Where                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| Work that belongs to the project                 | Readable files in the project, so Git tracks them                           |
| Results and history of one project               | The project's own database, `.shopfloor/state.db`                           |
| Settings and lists shared by all projects        | Shopfloor's database on this computer                                       |
| Passwords, keys and tokens                       | The system keychain or the Password and secrets vault, never a project file |
| Large files such as recordings and system images | A local data folder, linked from the project                                |

## Rules for every tool

- It works without an account and without an outside cloud service. AI providers are the exception, because the system depends on them.
- It works without Docker wherever that is possible, and says so clearly where it is not.
- It runs on Windows, macOS and Linux. Where one system cannot do something, the tool says so.
- It is Shopfloor's own version under the MIT license. No GPL code, artwork, manual text or brand name is copied in.
- Agents work in their own worktree, never on a person's open files.
- Anything that cannot be undone pauses for a person. That includes production changes, sending messages, real hardware and public releases.
- Security tools work only on systems the user is authorized to test.
- Every tool can be used by keyboard, and its data can be exported.

## Tools that gain from the optional server

These 13 tools work in the desktop app, but need the optional self-hosted server to be shared or to keep running when the computer is off: [Product analytics](project-and-product-planning/product-analytics.md), [Preview sites](delivery-and-release/preview-sites.md), [Package registry](delivery-and-release/package-registry.md), [Feature flags](delivery-and-release/feature-flags.md), [Error tracker](delivery-and-release/error-tracker.md), [Metrics dashboards](monitoring/metrics-dashboards.md), [Uptime checks](monitoring/uptime-checks.md), [On-call alerts](monitoring/on-call-alerts.md), [Sign-in server](local-services/sign-in-server.md), [Help desk](service-desk-and-device-management/help-desk.md), [Device manager](service-desk-and-device-management/device-manager.md), [Over-the-air updater](mobile-studio/over-the-air-updater.md), [Mobile crash reporter](mobile-studio/mobile-crash-reporter.md).

## Decisions still open

| Question                                                                               | Why it matters                                                                                                                                           |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| May mobile tools talk to Apple and Google?                                             | Store releases and notifications to real phones cannot work any other way. This would be an exception to the rule that new tools use no outside service. |
| May Cloud security checker and similar tools connect to the user's own cloud accounts? | The account is the thing being checked, so the same exception applies.                                                                                   |
| When does the server arrive?                                                           | The vision and ADR-010 say Shopfloor has no server. Both must change before it is built.                                                                 |
| Are the security limits right?                                                         | The files assume a locked list of authorized targets, and no remote-control implants, hidden tunnels, login capture or copied exploit code.              |
| Which existing engines may be reused?                                                  | Each file lists possible building blocks. Each one's license must be checked before use.                                                                 |

## What a tool file contains

1. **What it must do:** the features of the first complete version, and one test that shows it is finished.
2. **How it interacts with the system:** what it receives, produces, saves, and needs approval for.
3. **How it is used in a pipeline:** an example and the result that lets the pipeline continue.
4. **See how it works:** documentation of similar products. These are for learning how the work is done. Check each product's terms before studying it closely, and never copy its code, text or artwork.
