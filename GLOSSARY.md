# Glossary

**Project**: a codebase and its pipelines. Conceptually a factory.

**Pipeline**: a flowchart that turns a declared input into a declared output.

**Node**: one machine in a pipeline: agent, command, decision, human or per-item.

**Item**: one thing passed from node to node: a value and its type, such as text, a circuit or a finding.

**Per-item node**: starts one run of a pipeline for each item it receives.

**Run**: one pass of work through a pipeline. A pipeline can have many runs at once; past the project's limit, new runs are queued.

**Entry point**: what starts a run: a person, another pipeline, an event or a schedule.

**Handoff**: one pipeline's output becoming another's input.

**Library**: the user's shared tools, skills, prompts and personas, available to every project.

**Skill**: written instructions for how to do a kind of work. **Prompt**: what a node is asked to
do. **Persona**: who the agent is told to be. Projects hold their own copy of each.

**Dependency**: a task that must be merged before another can start, as recorded by the planner.

**Course**: an ordered set of lesson blocks, shareable as a file.

**Rule**: a plain-English requirement with an agent instruction and an enforced check.
Locked (never overridden), overridable (needs a recorded reason) or recommended (advice).

**Quest**: a light PRD holding related tasks on the board. The name can be changed.

**Task**: one piece of work that enters a pipeline.

**Hub**: the home screen: everything waiting on the user, and every project, pipeline and run.

**Takeover**: the user doing a node's work, or handing theirs to AI, for one run.

**Slop**: work that fails checks, can't be explained by its developer, is bloated or off-spec,
wastes runs, has poor UI/UX, adds unnecessary tests, is unclean, or ignores established practice.
