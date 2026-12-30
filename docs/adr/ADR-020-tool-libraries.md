# ADR-020: Tool libraries are files, and designs keep their own copy

## Status

Accepted

## Context

Users can add to many tools: parts, shapes, scripts, rules. The skills and prompts of agents already
have a library in the database (ADR-012). A part belongs to a design that lives in Git, and is shared
with people who don't have the same database.

## Decision

One module, `src/main/library/tool-library.ts`, stores the entries of every tool. A tool adds its kind
to `src/shared/library/kinds.ts`: the format, what a new one starts with, what comes with Shopfloor
and how the names of its design files end.

- **One entry is one YAML file,** `<kind's folder>/<id>.yaml`, in `shopfloor-library` in the project or
  in `~/.shopfloor/library` for all projects of the user. The same file is what export gives and import
  reads. A file that can't be read is shown with the reason, and the others still work.
- **A design keeps a copy of each entry it uses,** under `library.<kind>.<id>` in its own file, with the
  version. It opens without the library, and no change to an entry changes a design by itself.
- **Where an entry is used is read from the design files,** not from a list that could be out of date.
  Whether a design is behind is decided by the content, since a person may edit a file by hand.
- **Deleting an entry that is in use is refused** with the places, until the person confirms it. The
  same goes for a project that can't be read. The designs keep their copy.
- **What an agent makes is a draft** (`draft.madeBy` in its file) until a person approves it. No design can
  use a draft, and a change, a copy or an export of one is still a draft.
- **Built-in entries are part of the code** and can only be copied.

## Consequences

- A design file is larger, and two designs can hold different versions of one part. The screens show
  which designs are behind.
- Every design file that can use an entry has to be YAML with `library` at the top.
