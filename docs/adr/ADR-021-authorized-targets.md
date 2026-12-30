# ADR-021: Security tools only reach authorized targets

## Status

Accepted

## Context

Security tools may work only on systems the user is authorized to test. A mistyped address, a redirect
or a name that moved can send a scan to somebody else. Agents and pipelines start these tools too, so
the limit can't depend on what they were told.

## Decision

Each project has one list: who gave permission, the first and last day, the targets, what to leave
alone, and other rules as text.

- **Only a person changes it.** The project's settings screen is the only thing that writes the list. It
  is kept in the person's own folder, `~/.shopfloor/authorized-targets/`, not in the project, so no
  branch, pull request or agent can bring its own. It is a file and not a row in Shopfloor's database,
  because `shopfloor tool` runs without the database (ADR-018).
- **Without a list, nothing runs.** The same goes for a list that can't be read.
- **An action says what it is aimed at.** `target` in `src/shared/tools.ts` names the option. The command
  checks it before the action starts, wherever it was started from.
- **An action gets its network from the command.** `network` (`src/main/authorized/network.ts`) checks
  every connection and every redirect again. A test fails when the code of a tool opens a connection in
  another way.
- **A name is kept to the addresses it had when the person saved the list.** The screen shows them. The
  name is looked up once for each connection, and the connection goes to the address that was checked,
  so a second lookup can't lead elsewhere. A name that has moved is refused until a person saves again.
- **What to leave alone wins.** A name there covers every name under it. An address of such a name is
  refused too, except for a listed name that shares it.
- **Every refusal is recorded** next to the list, with the tool, the target, the reason and the pipeline
  step. The settings screen shows the last 200.
- **Agents see the list** in the description of a tool that needs it, but have no way to change it.

## Consequences

- A name behind a service that changes addresses often stops working until the list is saved again, or
  until its address range is listed.
- `*.example.com` can't be a target, because nobody can say where it leads. List the names or addresses.
- A tool that starts another program, such as a browser, has to send that program's traffic through
  `network` as well. The first one that needs this builds it.
- This limits Shopfloor's tools. A pipeline step that is a command of its own, such as `curl`, is not
  checked. Such a command could also write to the person's folder, like any program they run.
- The Engagement manager will build on this list and add the client, the evidence and encryption.
