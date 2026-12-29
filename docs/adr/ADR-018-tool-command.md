# ADR-018: One command for every built-in tool

## Status

Accepted

## Context

Every tool works from its screen, in a pipeline and for an agent. A pipeline step is a command
(ADR-015), so a tool needs a command that runs on three systems, also on a computer that has only the
installed app and no Node.js.

## Decision

`shopfloor tool <name> <action>` runs one action of one tool.

- **One list.** `src/shared/tools.ts` names every built tool and its actions. The command, the app and
  agents read it. `src/main/tools/actions.ts` has the function behind each action, and the screens use
  the same functions.
- **The app is the program.** A step's shell gets a folder on its path with a small `shopfloor` script.
  The script starts Shopfloor's own program as Node.js, without a window, on `out/main/cli.js`. Nothing
  is installed on the computer, and the command always has the version of the app that runs the step.
  So the code behind an action can't load Electron.
- **Results are recorded, not claimed.** The command writes what it measured to a file named by
  `SHOPFLOOR_RESULT_PATH`. Shopfloor keeps it with the step (`wave_steps.result_json`), also when the
  check fails.
- **Items go to the port made for their type,** or to one that takes anything. The step's ports are in
  `SHOPFLOOR_OUTPUT_PORTS`, since a tool can't know how its step was drawn.
- **Exit codes:** 0 the check passed, 1 it failed, 2 it could not be done.

## Consequences

- An action starts a new process each time, which takes about a second. Screens call the function
  directly instead.
- Outside a Shopfloor step the command isn't on the path.
- Agents don't get this command on their path. They use tools only through the ones their step names.

## Agents

An agent step lists the actions it may use (`tools: [tool/action]`). The agent is told about no others.

- Claude and Ollama models call them through the app. Codex and Grok Build start their tool servers
  themselves, so they get one, `shopfloor agent-tools`, that passes every call on to the app through a
  local socket only this person can open. Either way the action runs as the command above.
- The app gives the action what the step received and the run's task, so the agent doesn't copy them.
- An action with `approval` in the list pauses the run each time and shows the person what it was asked to
  do. So does a pipeline step that runs one. A script that runs it inside a pipeline is refused, because
  the run can't ask from there.
- Every use is kept with the step (`wave_steps.tool_uses_json`): input, result, or why there is none.
- Codex waits a day for an answer. Grok Build gives up after 100 minutes and goes on without the tool.
