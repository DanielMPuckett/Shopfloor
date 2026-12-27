/**
 * Env-var naming conventions for scripts run inside a worktree
 * (`environment.setup`/`teardown`/`start`) — kept in one place so later
 * tickets (M4-06's dev-server spawn/stop logic) don't have to reverse the
 * convention out of `manager.ts`'s port-env code.
 *
 * `SHOPFLOOR_PORT_<NAME>` (built today in `manager.ts`'s `createWorktree`
 * step 6) is the precedent this follows: one env var per worktree-scoped
 * resource, upper-snake-cased, `SHOPFLOOR_`-prefixed.
 *
 * M4-01 (this ticket) is schema/convention only — it does NOT wire this env
 * var into `createWorktree`'s actual env-building step. That's a deliberate
 * call, not an oversight: a dev server launched via `environment.start`
 * needs its own isolated DB file (so concurrent worktrees' dev servers don't
 * fight over the same SQLite file the pipeline runner itself holds open),
 * and deciding when/how that file gets created (e.g. copied/seeded from
 * the project DB, or started empty) is dev-server lifecycle behavior —
 * M4-06's job, the same ticket that builds the actual spawn/stop logic
 * `environment.start` feeds. Wiring this constant into `createWorktree` now,
 * ahead of that decision, would mean picking the file-creation behavior
 * blind.
 */
export const DB_PATH_ENV_VAR = 'SHOPFLOOR_DB_PATH'

/**
 * The conventional per-worktree dev-server DB file path this env var should
 * point to, once M4-06 wires it up: a worktree-local file distinct from the
 * project-level `.shopfloor/state.db` the pipeline runner itself uses, so a
 * running dev server never contends with the runner for the same file.
 */
export function dbPathForWorktree(worktreePath: string): string {
  return `${worktreePath}/.shopfloor/dev.db`
}
