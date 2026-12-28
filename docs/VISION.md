# Shopfloor: Product Vision and Feature Outline

**Date**: 2026-12-27, extended to more engineering fields and related jobs. Terms are defined in [GLOSSARY.md](../GLOSSARY.md),
the interface in [DESIGN.md](DESIGN.md), and durable decisions in [adr/](adr/).

## Promise

**Your rules, followed every time.** Enforcement leads; teaching and gamification support it.

## Frame

Shopfloor extends CI/CD into AI-driven development. Each pipeline is a local CI/CD run that work
must pass before it reaches the pull request's own checks.

A project is a **factory**: input material passes through connected machines and comes out as a
finished product. No two factories are alike.

Shopfloor is also a single developer's open source (MIT) workspace for software engineering, electrical
engineering, mobile development, IT, cyber security, design and QA, plus the planning, writing, data
and release work around them. It has its own version of the tools those fields use,
including paid cloud products, and pipelines can run any of them.

## Goals

1. Reduce AI slop from developers learning AI-powered development pipelines.
2. Return the human to the loop where the agent fails.
3. Make agent frameworks consistent, repeatable and deterministic.
4. Teach students and professionals to build AI-powered software pipelines.
5. Gamify the pipeline process, reward good habits and encourage gains in efficiency.
6. Let users customize the look, feel, tools, loops and processes.
7. Support complex pipelines (loops, condition breaks, self-improvement, visual walkthroughs,
   custom tooling) with developer freedom and little overhead managing skills, tools and MCP
   servers.
8. Be the central hub for all of a developer's projects.
9. Be a one-stop shop for software engineering, electrical engineering, mobile development, IT, cyber
   security, design, QA and the jobs around them.

## Audience

- **Primary**: developers who code and are new to agent pipelines. Advanced controls are
  revealed as they grow.
- **Also**: students (high school upward) and continuing professional education.
- **Also**: electronics, mobile, IT, security, design, QA, data and writing users, from beginners to experienced
  professionals. The engineering modules are for real work, not only for learning.

## Problems solved

| Problem | Answer |
|---|---|
| Skill-based workflows skip steps | The engine, not the model, controls step order and gates |
| AI slop | Rule tiers, checks, judged rubrics, comprehension |
| Agents fail silently or thrash | Stop gates hand control to the human |
| Results vary run to run | Fixed process and versions; measured success rate over N runs |
| Juggling skills, tools, MCP servers | One library, assigned per agent in a visual editor |
| No way to learn this well | Tutorials and courses on real pipelines |
| Work scattered across tools | One cockpit for all projects |
| Each field needs its own set of apps, many of them paid | One workspace whose modules share projects, rules and results |

**Slop** means: failing checks, code the developer can't explain, bloat or off-spec work,
wasteful runs, poor UI/UX, unnecessary tests, unclean code, ignored engineering practice.

## What sets it apart

Parallel-agent apps are common, and Archon already offers gated YAML workflows. The bet is the
combination: enforced process, human takeover, teaching and efficiency scoring. This comes from a
brief web search of mostly vendor and blog sources and has not been independently verified.

## Model

- A project has one or more pipelines, each a flowchart.
- A node is an agent, command, decision, human or per-item step. It declares one or more inputs and
  outputs, each one or many of a type (text, image, PR, agent output, user-defined). Connections that
  don't match are refused.
- A node's rules decide what happens next: branches, loops with limits, fallbacks. Conditions read
  recorded results, never an agent's say-so.
- Parallel branches join at a node that waits for all inputs.
- A pipeline can feed another, in this project or another one. It continues automatically unless
  a human stop is placed between them. The receiving project's rules apply.
- The user defines entry points: manual, another pipeline, an event or a schedule.
- Tools are shared at fixed versions. Skills, rules, prompts and personas are copied, so they can be improved
  locally and published back by choice.
- How much the AI does follows from each node's rules, prompt and persona. There are no autonomy
  modes. Any node can be taken over, or handed to AI, for a single run.

## Core journey

1. Add a project: clone a repository (into the projects directory), open a folder (used in
   place), or start new.
2. Import skills, rules and workflows from `.agents`, `.cursor`, `.claude` and similar.
3. Describe what you want. Shopfloor drafts the pipeline; you adjust it in the flowchart.
4. Write rules in plain English. Shopfloor creates the agent instruction and an enforced check,
   explains both, and you approve. A rule that can't be checked gets a reviewer node or human
   approval instead.
5. Run. Work what arrives in the hub: approvals, agent questions, failures, PR reviews.
6. See metrics; approve proposed improvements.

## Features

Status comes from project docs and a light code search and was not re-tested.
**B** built, **P** partial, **N** new.

### Projects and work
- B: multiple projects, quick switcher
- B: open an existing folder in place (dialog → `.shopfloor/` → registered project) — verified
  against code, fully wired end to end
- N: GitHub clone, new project, config import from `.agents`/`.cursor`/`.claude`-style
  directories (none of the three exist yet; "open folder" above is the only add-project path
  built so far)
- P: quests (renameable): light PRDs holding tasks, on a per-project board plus one view across
  projects; cards move with run state — verified: the per-project board (`QuestBoard.tsx`, a
  real working drag-and-drop Kanban) exists; the cross-project view does not — quest queries
  are inherently per-project in the IPC surface today, not partially built, unbuilt.
  (Milestone 3 adds the cross-project view and renames Quests → Board.)
- P: optional GitHub Issues sync per project — verified: a real, working one-click GitHub
  issue → task import exists (picker UI + IPC + persisted source issue fields); "P" because
  it's a one-time pull, not a continuous/polled sync
- N: hub home screen: everything that needs the user (acted on in place), every project and
  pipeline with live run positions, and a task box available from anywhere — verified: 100%
  missing; the app's actual root route (`RootRedirect`) is a hardcoded stub that always
  redirects to the add-project empty state regardless of registered projects, dead/unfinished
  code from an early milestone. (Milestone 3 — the Hub becomes the real root route.)
- N: any number of concurrent runs of the same pipeline, shown as counts on its steps and listed
  individually when opened — verified: 100% missing; `submitRun` does no per-pipeline run-count
  bookkeeping at all today.

### Review and code
- N: review any PR in the repository, line comments, approve, request changes, merge, synced to
  GitHub — verified: 100% missing; only PR *creation* (`createPullRequest`) and issue listing
  exist in `github.ts` today, nothing reads a diff, lists PRs, comments, approves or merges.
  (Milestone 3.)
- N: code editing, terminals, dev servers, preview and logs — verified (Milestone 4 grill):
  mixed, not 100% missing. `@monaco-editor/react` and `node-pty` are real dependencies for
  unrelated purposes (pipeline YAML editor; driving an agent CLI's PTY non-interactively) —
  no in-app source editor, interactive terminal, dev-server launcher, or preview pane anywhere
  (all four genuinely 0%, no reusable scaffolding). But worktree setup/teardown lifecycle
  *is* solidly built already: `createWorktree` (`worktree/manager.ts`) runs a project-
  configured setup script eagerly on worktree creation and a teardown script automatically on
  cleanup, both non-interactive one-shot scripts, and already assigns isolated per-worktree
  ports (`port-assigner.ts`) injected as `SHOPFLOOR_PORT_<NAME>` env vars — `environment`'s
  YAML schema just has no `start` field for a dev server yet (`additionalProperties: false`
  blocks adding one without a schema change) and no DB-path env convention beyond ports.
  Separately, `InvokeModelStep.mcp_servers` is a real half-built mechanism: today it's a
  boolean "unlock the entire global tool registry" switch, not per-step filtering by name —
  `codex`/`grok` providers do pass it through to their own CLIs correctly, but the in-
  process tool loop (Anthropic/Ollama path) ignores it. Split into its own milestone (see
  Internal milestones) given its size.
- N: CI and deploy status — verified: 100% missing, no code reads check runs, workflow runs or
  deploy status anywhere. (Milestone 3, alongside PR review.)

### Pipelines
- B: visual builder with two-way YAML sync
- B: model, shell, test, human-gate, grade-branch and custom script steps
- N: the user chooses the model for each agent node
- N: a node accepts and produces one or more items, each one or many of a type; a pipeline whose
  inputs are not met cannot run
- N: a per-project limit on runs at once, with the rest queued; a warning when two runs change
  the same file, with a way to pause one — verified: 100% missing; no run-limit setting, queue,
  or file-touch/overlap-tracking concept exists anywhere in the code (an earlier assumption
  that Milestone 1 added an unenforced run-limit setting does not hold — the setting itself
  isn't there to enforce).
- N: navigation by scope: Hub, Learn and a menu are app-wide; Board, Pipelines (with rules and
  metrics), Review and Code appear inside a project — verified: current nav
  (Projects/Quests/Boss Fights/Grade History/Mastery/XP/Library) is a full gamified-learning
  structure sharing no vocabulary with this target; this is a wholesale information-
  architecture gap, not a handful of missing widgets. (Milestone 3 does the full rename/
  restructure in one pass.)
- N: course builder: drag blocks into a ready-to-run course, share it as a file, drop it to run
- N: a per-item node, with its own shape, runs a pipeline once for each item and can wait for all
  of them; the builder assistant detects many-into-one and recommends an approach — verified:
  100% missing, no per-item/foreach node kind exists today
- N: task order comes from what the planner is told (skills, rules, persona, prompt); per-item runs
  wait for the tasks they depend on — verified: no planner/task-ordering concept exists at all
  (not even the keyword-matching the throwaway prototype used)
- N: editors for skills, prompts and personas, saved in the library and copied into projects, with
  an AI assistant that drafts and reviews them; nothing changes without approval — verified: no
  library/skills/rules/prompts/personas storage concept exists anywhere in the code; fully new
- N: generate a pipeline from a description; typed connections; loops, fallbacks, parallel join,
  cross-pipeline and cross-project handoffs, entry points. Verified against code: pipelines
  today are a flat ordered list of steps run in sequence, with no graph/node/port model at all —
  this is genuinely new work, not an extension. Two exceptions worth reusing: `human-gate` steps
  already give a real, working stop-gate/takeover primitive; `if-grade-below` already gives
  narrow, condition-driven branching (to a named sub-pipeline on a grade threshold) that the
  general per-node rule model can build on rather than replace outright. (Milestone 1, built.)
  "Generate a pipeline from a description" itself verified separately for Milestone 2: no LLM
  call that drafts a pipeline from text exists anywhere yet — fully new.
- B: worktrees, ports; Ollama, Anthropic, Codex, Grok Build
- N: board, editor, review and checks work with no model connected

### Tools and skills
- P: MCP tools per model step
- N: shared library of tools (versioned) and of skills, rules, prompts and personas (copied into
  projects)

### Engineering modules

N: none of these exist as modules yet, though some extend features listed above. The 35 modules hold
160 tools, chosen from the December 2026 tool research. An optional server is the 161st.

| Field | Modules |
|---|---|
| Software | Diagrams and wireframes, API client and web traffic inspector, Code workspace, Test lab, Database workbench |
| Mobile | Mobile studio |
| Electrical | Circuit lab, Device simulator, Digital logic lab, Circuit board designer, Device buses and industrial protocols, Wireless and radio, Chip design |
| IT | Terminal and remote access, Containers and infrastructure, Network lab and packet analyzer, Monitoring, Local services, Service desk and device management |
| Security | Code and dependency security, Security engagement workspace, Detection and log analysis, Attack and defense exercises, Reverse engineering and malware analysis, Forensics, Identity and password auditing |
| Design | Design studio, Image and motion editor |
| QA | QA workspace |
| Planning | Project and product planning |
| Technical writing | Documentation studio |
| Data | Data studio |
| DevOps | Delivery and release |
| Shared | Safe sandbox, Notebooks and reports |

- Shopfloor rebuilds the tools in its own system instead of fully integrating the originals, so it can
  extend them and make them work together. No GPL code is copied in.
- Paid cloud products are in scope, and size alone is not a reason to leave one out.
- The new modules never communicate with a SaaS platform. AI providers are exempt because the product
  depends on them.
- An optional server, hosted by the user, can keep chosen tools running while the computer is off and
  let others join. It is off by default and never required. [ADR-010](adr/ADR-010-full-cockpit.md)
  says there is no server, so a new decision record must come before it is built.
- Docker is optional. Every module that can work without it does, and the Safe sandbox does not need it.
- Electrical users can draw a schematic, test it and simulate the product. Building and industrial
  power are out of scope.
- Red team and Blue team users are both fully supported, for professional work as well as learning, on
  systems the user is authorized to test.
- Rebuilt products are studied through public documentation, open file formats and lawful use. Their
  code, artwork, manuals and brand names are not copied, and each product's terms are checked first.
- Modules reuse permissively licensed engines for work such as circuit solving, compiling and
  decompiling. Shopfloor builds the screens, workflow, rules and links between modules.
- Pipeline items gain new types: circuits, firmware, captures, findings, evidence,
  designs, test runs, datasets and app builds.
- Each security engagement records its authorized targets and dates as a locked rule. A step aimed at
  any other target does not run.
- Two exceptions to the no-SaaS rule are allowed, because nothing else can do the work. Mobile tools may
  connect to Apple and Google to publish to their app stores and to test apps, including notifications
  to real phones and the stores' own test modes. IT and security tools may connect to a user's own cloud
  accounts, only when the user sets that up.
- Users can test Android and Apple apps inside Shopfloor, on simulated phones and on connected ones.
  Apple's simulator runs only on a Mac.
- Command-and-control implants, hidden tunnels, login capture and copied exploit code are not built.
- Black-box work covers safe sandboxes, security testing without inside knowledge, and software testing
  from inputs and outputs alone.

### Rules and enforcement
- N: locked, overridable and recommended rules, committed with the repo
- N: overrides need a recorded reason, shown on the PR and counted in scores
- N: judgment calls go to a reviewer node and the human decides
- N: user governs whether a rule covers agent work, their own edits, or both
- P: static analysis; add security and secret checks

The promise is that work does not move forward until its checks pass. It cannot guarantee that an
agent never attempts a violation inside a step, or control changes pushed outside the app.

### Consistency, metrics and improvement
- B: transcripts, token capture, grading, history, triggers, skill rewrite
- N: effectiveness (passed without rework, held after merge) and efficiency (cost and time per
  finished output), per pipeline and node; N-run evaluation
- N (change to built behaviour): propose with evidence, apply only after approval, never edit
  locked rules or gates

### Look and learning
- N: professional interface with a light game feel: a living flowchart, one shape per node kind,
  one colour per state (waiting, running, done, needs you, failed), detail on selection only
- P: scores and milestones for good habits (XP exists)
- B: challenges from real diffs
- N: tutorials and courses (high school to professional) as shareable files; how much is
  explained is set separately from how much the AI does
- N: onboarding starts from the user's experience
- Buildings, bosses and factory vocabulary in the interface are removed (built today)

### Platform
- P: Windows, macOS and Linux packaging and auto-update
- B: local-first storage, OS keychain
- Pipelines run only while the app is open

## Goal coverage

| Goal | Feature areas |
|---|---|
| 1 Reduce slop | Rules and enforcement, Look and learning |
| 2 Human in the loop | Pipelines, Projects and work (hub) |
| 3 Consistency | Pipelines, Rules, Consistency and metrics |
| 4 Teaching | Look and learning |
| 5 Gamify | Look and learning, Consistency and metrics |
| 6 Customize | Pipelines, Tools and skills |
| 7 Complex pipelines, low overhead | Pipelines, Tools and skills |
| 8 Central hub | Projects and work, Review and code |
| 9 One workspace for all fields | Engineering modules |

## Non-goals

- Third-party plugin system or marketplace
- A required account or server, cohort tracking or leaderboards
- Linear integration
- Building and industrial power design

## Open decisions

Confirm these with the developer before writing the spec that depends on them.

| # | Question | What the prototype does now | Decided |
|---|---|---|---|
| 1 | Two runs change the same file: warn only, or pause the newer one? | Warns, with a pause button | Pause the newer run automatically the moment it touches a file an in-flight run already owns; the developer resumes it manually once resolved. |
| 2 | Does a run waiting on the user count against the limit on runs at once? | No | Yes. The limit is a per-project, user-set number, not a fixed default. |
| 3 | Must the user answer a comprehension question before approving a PR? | Yes when explanations are "Full"; any answer passes | Required only at the "Full" explanation level; the answer must actually be correct, not merely present. |
| 4 | Is an input met by any earlier node, or only the one directly before? | Any earlier node | Only the node directly before it on that edge; a pass-through node/edge is needed for anything further back. |
| 5 | "One or more items": several types, several of one type, or both? | Both | Both — a port can carry several items of different types at once (e.g. an issue, a screenshot, and the user's initial prompt together), and/or several of one type. |
| 6 | Is rule scope per rule, defaulting to agent and human work? | Yes | Yes — governance scope is a per-rule setting (`governanceScope: agent/human/both`, already modeled in Milestone 1), defaulting to `both`. |
| 7 | Can a pipeline have several entry points? (The goal says user-defined.) | One | Yes, several (manual, another pipeline, event, schedule). |
| 8 | What can a lesson's code task run, given shared course files must not run code unchecked? | Looks for a piece of text | open |

Also assumed, not confirmed: the app suggests tools and the user assigns them; courses reach true
beginners although the app targets working developers; the interface says "Project".

Learn still needs a major design pass. The developer asked for a large overhaul, liked custom
lessons, and asked for built-in drag-and-drop course tools; the builder in the prototype is a first
attempt that has not been reviewed.

## Risks

- **One release**: everything ships at once, including all engineering modules, so there is no
  outside feedback until it all works.
- **Enforcement limits**: the engine guarantees order, gates and checks, not behaviour inside a
  step. Codex and Grok Build run their own tool loops, so risky-action stops may not work there.
  This needs to be verified.
- **Custom scripts and MCP servers** run outside code, so rules must cover them.
- **Module scope**: circuit boards, reverse engineering, radio and chip design are each full products.
  Finish and test each stage in daily use before starting the next.
- **Security tools**: antivirus programs may flag them, and some countries restrict supplying them. Get
  legal advice before release.
- **High school users**: check hosted-provider age terms. Local Ollama may be the student path.

## Internal milestones (one public release)

Milestones 1-6 complete as of 2026-12-27 (QA PASS on Milestone 6). A concurrent session
extended this list with Milestone 7 (Engineering modules) while Milestone 6 was in
progress — the "all internal milestones complete" framing used earlier in this cycle is
now stale; 7 exists and is not started. This list is the engineering path to one public
release; it does not itself include a scoped public-release-readiness pass (hardening,
packaging, docs for external users, etc.) — if one is wanted, that is a separate decision
to make explicitly, not something this list already implies.

1. Enforcement core: flowchart model, typed ports, rules, loops and returns, stop gates, takeover
   — **done**
2. Authoring: clone, import, onboarding, pipeline generation and builder assistant, per-item nodes,
   library and editors — **done**
3. Hub (queue, overlap warnings), board, PR review, and the full nav restructure to the
   Hub/Learn/menu + Board/Pipelines/Review/Code scope model — **done**
4. In-app code environment: code editing, terminals, dev servers, preview, logs — split out of
   the original Milestone 3 grouping once the gap check showed it's a small IDE on its own,
   not a handful of widgets alongside the hub/queue/board work — **done**
5. Metrics, improvement, evaluation — **done**
6. Tutorials and courses — **done**
7. Engineering modules, in four internal stages:
   - Stage 1: Diagrams and wireframes, Safe sandbox, API client and web traffic inspector, Code
     and dependency security, Circuit lab, Terminal and remote access, Code workspace
   - Stage 2: Design studio, QA workspace, Test lab, Device simulator, Digital logic lab,
     Database workbench, Containers and infrastructure, Security engagement workspace,
     Detection and log analysis, Documentation studio, Mobile studio
   - Stage 3: Project and product planning, Delivery and release, Data studio, Attack and
     defense exercises, Network lab and packet analyzer, Monitoring, Circuit board designer,
     Reverse engineering and malware analysis, Forensics, Notebooks and reports, Local services
   - Stage 4: Service desk and device management, Image and motion editor, Identity and
     password auditing, Device buses and industrial protocols, Wireless and radio, Chip design

## Decision records

[ADR-008](adr/ADR-008-enforced-rules.md) rules,
[ADR-009](adr/ADR-009-no-plugin-system.md) no plugins,
[ADR-010](adr/ADR-010-full-cockpit.md) cockpit,
[ADR-011](adr/ADR-011-pipeline-graph.md) pipelines,
[ADR-012](adr/ADR-012-library-copies.md) library,
[ADR-014](adr/ADR-014-tutor-rules-reuse-engine.md) tutor rules reuse the Rule engine.
