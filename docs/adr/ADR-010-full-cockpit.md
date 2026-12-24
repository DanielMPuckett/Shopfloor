# ADR-010: Shopfloor is the developer's full cockpit

## Status

Accepted

## Context

Shopfloor should be the central hub for all projects, and serve everything from hands-off
software factories to AI-assisted learning. A cockpit competes with the developer's IDE.

## Decision

Keep the full cockpit: code editing, terminals, dev servers, preview, logs, CI and deploy status,
a task board, and review of any pull request (line comments, approve, request changes, merge,
synced to GitHub).

Shopfloor works with no model connected. Pipelines run only while the app is open; there is no
tray process or server.

## Consequences

Much larger scope. The developer can do manual work without leaving, and take over any node.
