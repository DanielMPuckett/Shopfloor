# ADR-015: Steps pass items to each other

## Status

Accepted

## Context

ADR-011 says a node accepts and produces typed items. Until now the engine only counted deliveries:
a step could wait for another step, but never saw what that step made. No tool can work in a pipeline
without its input.

## Decision

An item is a type and a JSON value. Each edge carries the items its source step put on that port.

| Step | What it receives | What it returns |
|---|---|---|
| Custom, shell, tests | A JSON file of items by port | A JSON file of items by port, or else what it printed |
| Agent | Items in its prompt; pictures as images | Its reply as one text item, and checked items for its typed ports |
| Human gate, handoff | Items | The same items |
| Grade branch | Items, given to the branch it takes | The branch's result, or the same items if it takes none |
| Per-item | Items, one for each run | Every run's result in item order, or the same items if it doesn't wait |

- **Joins:** a step gets the items of all its edges, in the order the edges are declared.
- **Failure:** the fallback or loop step gets the items the failed command returned. If it returned
  none on that port, it gets the error and everything the command printed.
- **Loops:** the target gets its original items plus the latest feedback, not that of every try. All
  steps between the target and the looping step run again. Before, only the target did, so the check
  that caused the loop was never repeated. A side branch that joins the
  path again later runs again too. One that never does is left alone, so a handoff on it isn't
  started twice. A loop inside another loop doesn't get new tries each round.
- **Per-item retries:** each run gets its own item plus the feedback.
- **Empty lists:** a step that needs an item does not start, and a per-item step starts no runs.
- **A pipeline's result** is what its last steps returned. If none of them started, it is what they
  were sent.
- **Handoffs** give the items to the new run. They are stored with a queued run, so it still has them
  after Shopfloor restarts.

Item files live in a temporary folder, not the worktree: the worktree is committed when a run ends,
and per-item runs share it. Commands get paths because environment variables have size limits.

An agent is shown at most 16,000 characters of input. The longest items are cut in the middle, and
when there are too many items the last ones are left out; the prompt says so either way. That leaves
a model with a small context, such as a local one, room to work.

**The task:** the first steps of a run get its task as an item, after whatever else the run starts with.
An agent isn't shown it, because every prompt already begins with the task, but it is shown what is
attached. When a step returns the task with more attached, Shopfloor keeps that with the task. Nothing is
taken off by leaving it out. A handoff's new task gets the old one's items.

**Formats:** Shopfloor's own types have a version and a format (`src/shared/item-types.ts`), checked when
a command returns an item and when a run starts with one. A step whose ports can only hold such types
fails when all it returns is text. A type a developer names is not checked.

**Items from an agent:** the types on an agent step's outputs are what it has to return. The prompt gives
their formats and names a file in the worktree for them. A model without file tools puts the same JSON at
the end of its reply, so every AI tool can do it. A model in Ollama is asked for the items after its work
instead, and Ollama holds the answer to the format, because a small model gets lost in a long one. Shopfloor checks every item and that the files it links
exist in the project, and fills in their size and fingerprint. The agent gets two tries to correct what is
wrong, then the step fails. An empty list is a valid answer. The items are kept with the task.

## Consequences

- Agents in existing pipelines now see the previous step's output, so they use more tokens.
- A run that was in progress when Shopfloor closed still fails on the next start, as before. Its items
  are lost with it. Continuing it would mean repeating a half-finished step, which may not be safe.
- An agent whose items are wrong is started again to correct them, which costs more tokens.
