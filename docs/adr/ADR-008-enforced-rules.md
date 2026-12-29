# ADR-008: Rules are enforced by the engine

## Status

Accepted

## Context

Agents skip instructions. The product's promise is "your rules, followed every time", so a rule
cannot be only text in a prompt.

## Decision

- The user writes a rule in plain English. Shopfloor produces an agent instruction and an
  enforced check, explains both, and applies them only after approval.
- A rule that cannot be checked automatically gets a reviewer node or human approval.
- Rules are locked (never overridden), overridable (needs a recorded reason, shown on the PR and
  counted in scores) or recommended (advice).
- The user chooses whether a rule covers agent work, their own edits, or both.
- Pipeline conditions read recorded results, never an agent's say-so.
- Every rule on a step counts. Rules that go back and try again come first; the others decide once
  the tries are used up. A rule about a grade judges finished work, so a step that breaks down
  stops the run unless another rule covers failures. A grade that can't be had stops the run too.
- A rule about an exit code names the code that means the step went well, so that code is no failure.
  On a step that runs no command, such a rule stops the run.
- A receiving project's rules apply to work handed to it.

## Consequences

The engine guarantees that work does not move forward until its checks pass. It cannot guarantee
that an agent never attempts a violation inside a step, or control changes pushed outside the app.
Codex and Cursor run their own tool loops; whether risky actions can be stopped there is unverified.
