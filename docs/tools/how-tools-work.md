# How tools work in Shopfloor

Every tool follows the rules on this page, so each tool's own file covers only what is different about it.

## Where a tool appears

- **As a screen.** A person opens the tool and works in it directly. No AI is needed.
- **As a pipeline step.** The tool runs one action, records a result and passes items to the next step.
- **As a tool for an agent.** An agent step can use it only when the step's `mcp_servers` list names it. This is how agents already get the Shopfloor terminal.

All three use the same code and the same saved data. A person can take over an agent's work at any step.

## What passes between tools

Steps are joined through typed ports. Shopfloor refuses to join two ports whose types do not match. The type system already accepts custom type names, so new types need no change to its format. The [vision](../VISION.md) includes new types. The exact names marked New below are proposals.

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
| `part`          | A reusable part: symbol, footprint and model   | New          |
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

## Every tool can work with every other tool

The lists above join tools that share a type, such as the Schematic editor and the Circuit simulator. Two tools that share no type still work together, because of one rule:

**Every tool receives a `task` and returns the same `task`, with its results attached.** This is on top of the types each file lists, so the files do not repeat it.

- A task carries the items attached to it, where each came from, and what must be true for it to be done.
- A tool opens the attached items it can receive. It shows the rest by name and leaves them unchanged.
- Send to reaches every tool. The tools that open the item come first. Any other tool gets a task with the item attached.
- Sending an item to the [Work board](project-and-product-planning/work-board-and-backlog.md) attaches it to a task, or makes a new task for it.
- Sending a task never skips a rule. Approvals, authorized targets and secrets work the same way as when the tool is opened directly.

## Adding a tool to a pipeline

Every tool can be a pipeline step. A person picks it from the list of tools, chooses one of its actions, and joins it to the steps before and after it.

- The step has one input port for each type the tool receives, one output port for each type it produces, and the `task` port on both sides.
- When a new step is added, Shopfloor joins it with a type made for it if there is one, and with the task otherwise. A person can change this.
- No input is required on its own. A step that needs something it did not get fails and says what is missing.
- The user's own scripts can be steps too, with ports they name themselves.

Steps already pass items to each other: [ADR-015](../adr/ADR-015-items-between-steps.md) has the rules, and [Custom Steps](../ARCHITECTURE.md#62-custom-steps) has the file format a tool's action reads and writes. **Still to build:** the `shopfloor tool` command, and giving a run's task to its first step as a `task` item.

## Parts and other things users make

A tool that comes with a library lets users add to it. This works the same way in every tool:

- Start from nothing, from a copy of a built-in entry, or from an imported file. An agent can draft one, and a person reviews it before it is used.
- Built-in entries cannot be changed, only copied.
- Each entry is a readable text file. It is saved in the project, or in the user's own library for all projects.
- A design keeps the version it was made with. When an entry changes, the user chooses whether to update the designs that use it.
- Deleting an entry that is in use lists where it is used, and asks first.
- Entries can be exported and shared as files.

An electronic part is one `part` item with a symbol, a footprint and a simulation model. The user can fill these in at different times. Each tool says what is missing when it needs it, so a new part can be drawn into a schematic before it has a footprint.

| Tool | What users can make |
| --- | --- |
| [Schematic editor](circuit-lab/schematic-editor.md) | Symbols and pins of a `part` |
| [Board layout editor](circuit-board-designer/board-layout-editor.md) | Footprint of a `part` |
| [Circuit simulator](circuit-lab/circuit-simulator.md) | Simulation model of a `part` |
| [Virtual circuit board](device-simulator/virtual-circuit-board.md) | How a `part` behaves when firmware runs |
| [Logic designer](digital-logic-lab/logic-designer.md) | Blocks |
| [Design system manager](design-studio/design-system-manager.md) | Components, colors and type styles |
| [Diagram editor](diagrams-and-wireframes/diagram-editor.md) | Shapes |
| [Wireframe builder](diagrams-and-wireframes/wireframe-builder.md) | Screen parts |
| [Script library](terminal-and-remote-access/script-library.md) | Scripts |
| [Detection rule editor](detection-and-log-analysis/detection-rule-editor.md) | Rules |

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

- It works without an account and without an outside cloud service. AI providers are exempt, because the system depends on them. Two more exceptions are allowed:
  - Mobile tools may connect to Apple and Google to publish to their app stores.
  - IT and security tools may connect to the user's own cloud accounts, only when the user sets that up.
- It works without Docker wherever that is possible, and says so clearly where it is not.
- It runs on Windows, macOS and Linux. Where one system cannot do something, the tool says so.
- It is Shopfloor's own version under the MIT license. No GPL code, artwork, manual text or brand name is copied in.
- Agents work in their own worktree, never on a person's open files.
- Anything that cannot be undone pauses for a person. That includes production changes, sending messages, real hardware and public releases.
- Security tools work only on systems the user is authorized to test. Each engagement has a locked list of authorized targets, and a step aimed anywhere else does not run.
- Remote-control implants, hidden tunnels, login capture and copied exploit code are not built.
- Existing engines with a permissive license may be reused under Shopfloor's own screens. Each file lists possible ones, and each license is checked before use.
- Every tool can be used by keyboard, and its data can be exported.

## Tools that gain from the optional server

The [vision](../VISION.md) includes this server, but [ADR-010](../adr/ADR-010-full-cockpit.md) still says there is none. A new decision record must come before it is built.

These 13 tools work in the desktop app, but need the optional self-hosted server to be shared or to keep running when the computer is off: [Product analytics](project-and-product-planning/product-analytics.md), [Preview sites](delivery-and-release/preview-sites.md), [Package registry](delivery-and-release/package-registry.md), [Feature flags](delivery-and-release/feature-flags.md), [Error tracker](delivery-and-release/error-tracker.md), [Metrics dashboards](monitoring/metrics-dashboards.md), [Uptime checks](monitoring/uptime-checks.md), [On-call alerts](monitoring/on-call-alerts.md), [Sign-in server](local-services/sign-in-server.md), [Help desk](service-desk-and-device-management/help-desk.md), [Device manager](service-desk-and-device-management/device-manager.md), [Over-the-air updater](mobile-studio/over-the-air-updater.md), [Mobile crash reporter](mobile-studio/mobile-crash-reporter.md).

## Decisions still open

Until this is decided, the tool it affects is not built to connect to those services.

| Question                                                                       | Why it matters                                                                                                                                                          |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| May the Push notification tester send to real phones through Apple and Google? | Delivery to a real phone cannot work any other way, but the allowed exception covers app store publishing only. Tests on an emulator are not affected by this question. |

## What a tool file contains

1. **What it must do:** the features of the first complete version, and one test that shows it is finished.
2. **How it interacts with the system:** what it receives, produces, saves, and needs approval for.
3. **How it is used in a pipeline:** an example and the result that lets the pipeline continue.
4. **See how it works:** documentation of similar products. These are for learning how the work is done. Check each product's terms before studying it closely, and never copy its code, text or artwork.
