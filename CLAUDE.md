## Dev Team

The Shopfloor project uses a multi-agent dev team. The **Project Manager** is always the entry
point — invoke `shopfloor:project-manager` (or `/project-manager`) when starting any new
feature or fix. All other agents are spawned as subagents by the PM or Senior Engineer.

Team members:
- `project-manager` — orchestrator, talks to the developer, runs grilling/spec/tickets
- `senior-engineer` — decomposes tickets into specialist handoffs, spawns specialists
- `ux-designer` — throwaway Storybook prototypes, design Q&A
- `database-developer` — schema, migrations, indexes
- `api-manager` — endpoints, contracts, validation
- `backend-engineer` — business logic, services, frontend implementation
- `qa-specialist` — post-implementation verification against original requirements
- `self-improvement-monitor` — post-cycle retrospective, edits team's own skills/docs

**Communication**: All inter-agent communication goes through the gitignored `.context/`
folder. See `.context/README.md` for the full structure. Never commit `.context/`.

**Autonomous/inline execution**: the developer may authorize performing specialist roles
inline in one session instead of spawning real subagents (e.g. for a long autonomous batch
across many tickets). This is fine, but the `qa-specialist` pass is not optional in that mode —
`pnpm tsc`/`vitest` passing is the specialist's own self-check, not independent verification
against each ticket's acceptance criteria. The Full MVP Completion cycle (#2-#25) ran entirely
inline and closed without a QA pass; run one (or ask the developer whether to) before treating
an inline cycle like that as done.

## Interface work

Read `docs/DESIGN.md` first. Use the components in `src/renderer/src/components` and the tokens in
`index.css`, never literal colours or font sizes. Run `pnpm storybook` and use the
`shopfloor-storybook` connection to look up a component before writing a new one. Tools share the
parts listed under "Tools" in `docs/DESIGN.md`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (DanielMPuckett/Shopfloor). See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (GLOSSARY.md + docs/adr/ at repo root). See `docs/agents/domain.md`.
