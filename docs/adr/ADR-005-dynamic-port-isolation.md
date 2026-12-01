# ADR-005: Dynamic Port Isolation for Worktrees

## Status

Accepted

## Context

Shopfloor supports a worktree pool — multiple git worktrees running in parallel (up to
`max_worktrees`, default 3). Each worktree runs its own instance of the project's development
services: application server, database, cache, etc.

If two worktrees start the same service on the same port (e.g., both try to bind `localhost:3000`),
one will fail with "address already in use." Without port isolation, parallel worktrees cannot
coexist.

Alternatives considered:

**Static port ranges**: Assign worktree 1 a range of ports (e.g., 3000–3009), worktree 2
a different range (3010–3019), and so on. The developer configures these ranges in
`shopfloor.yaml`. Problem: ranges must be large enough for all services, ranges across
projects on the same machine can still conflict, and the developer must manage the mapping
manually. Fragile as projects grow.

**Docker network isolation**: Each worktree runs in its own Docker network. Ports are only
exposed to other containers in the same network, eliminating host-level conflicts. Problem:
Shopfloor's key constraint is that Docker must not be a mandatory dependency. Requiring Docker
for port isolation breaks this constraint.

**Sequential-only worktrees**: Enforce that only one worktree runs at a time, eliminating
concurrent port conflicts. Problem: this defeats the purpose of a worktree pool. Parallel
execution is a core feature.

## Decision

Shopfloor uses **dynamic port allocation with environment variable injection**:

1. When a worktree is activated, Shopfloor asks the OS to allocate free ports by binding
   to port 0 on `localhost` (the OS assigns a free port). One free port is allocated per
   named port declared in `shopfloor.yaml`.

2. The allocated ports are injected into the worktree's environment as
   `SHOPFLOOR_PORT_<NAME>` variables (uppercased name) **before** the setup script runs.

3. Port declarations in `shopfloor.yaml`:

```yaml
environment:
  ports:
    - name: app
    - name: db
  setup:
    unix: scripts/setup.sh
    windows: scripts/setup.ps1
  teardown:
    unix: scripts/teardown.sh
    windows: scripts/teardown.ps1
```

This example would inject `SHOPFLOOR_PORT_APP` and `SHOPFLOOR_PORT_DB` into the worktree
environment before `setup.sh` (or `setup.ps1`) runs.

4. Setup scripts, test runners, and any process started within the worktree environment
   should read ports from these environment variables rather than using hardcoded values.

5. Port assignments are stored in SQLite for the duration of the worktree's lifetime and
   released when the worktree is torn down.

## Consequences

- **Setup scripts must be written to consume `SHOPFLOOR_PORT_*` env vars**: Developers who
  hardcode ports in their setup scripts will not benefit from port isolation and will see
  conflicts when running multiple worktrees in parallel. The UI wizard generates
  port-aware setup scripts by default.

- **Docker Compose users must pass env vars through**: If a project's setup script calls
  `docker compose up`, the Docker Compose file must reference the injected env vars rather
  than hardcoded ports. Example service definition:

  ```yaml
  services:
    app:
      ports:
        - "${SHOPFLOOR_PORT_APP}:3000"
    db:
      ports:
        - "${SHOPFLOOR_PORT_DB}:5432"
  ```

  The env vars are available to the setup script and are inherited by processes it starts,
  including Docker Compose. Shopfloor does not patch `docker-compose.yml` directly.

- **Port numbers are not stable across runs**: A service that ran on port 54321 in one run
  may be on port 54987 in the next. Developers should not hardcode these port numbers in
  tests or documentation. The env vars are the stable reference.

- **Ephemeral port range**: Shopfloor allocates ports in the OS ephemeral range. On some
  systems this range may be narrow. If a large number of worktrees are running across multiple
  projects, port exhaustion is theoretically possible, though unlikely in practice for
  `max_worktrees: 3`.
