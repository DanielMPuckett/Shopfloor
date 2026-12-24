# ADR-009: Customisation through settings, not plugins

## Status

Accepted

## Context

A full third-party plugin system was considered during planning and first chosen, then reversed.

## Decision

There is no plugin system or marketplace. Users customise look, tools, loops and processes through
settings, pipelines, the shared library and custom script steps.

## Consequences

Less surface to secure and keep stable. Custom scripts and MCP servers still run outside code, so
rules must cover them.
