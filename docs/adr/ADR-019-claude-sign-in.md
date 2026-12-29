# ADR-019: People sign in to Claude Code with their own account

## Status

Accepted. Decided by the project owner on 29 December 2026 (issue #81).

## Context

Shopfloor runs Claude Code, which comes with the Claude Agent SDK. Claude Code can use an API key or a
Claude account. [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance), read on
29 December 2026, say:

- A product may include Claude Code if the program is not modified, no way to sign in is removed, and
  each person uses their own account or key and pays for their own use. The product's maker has to agree
  to Anthropic's Commercial Terms.
- Another app may not offer Claude.ai login itself, send requests through people's plans on their
  behalf, or collect or store their Claude.ai sign-in.
- Developers who use the Agent SDK should use API keys. The rules don't stop a person from signing in
  to the unmodified Claude Code with their own subscription.

## Decision

- **Both ways stay:** an API key saved in Shopfloor, or the person's own sign-in to Claude Code.
- **Shopfloor has no Claude sign-in of its own.** Settings explains how to sign in with Claude Code, in a
  terminal. Shopfloor never asks for, reads or stores that sign-in.
- **Claude Code is shipped exactly as published.** Signing the app must leave the program alone, because
  it already has Anthropic's signature: `signIgnore` (macOS) and `signExts` (Windows) in `package.json`
  see to that, and the test of the installed app compares the program with the published one.
- **"Claude" only says what runs.** It is not part of Shopfloor's name or logo.

## Consequences

A person who wants to use their subscription needs Claude Code installed to sign in once. The rules can
change, so read them again before each public release ([RELEASING.md](../RELEASING.md)).
