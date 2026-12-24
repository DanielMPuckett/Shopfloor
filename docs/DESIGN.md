# Interface design

Agreed with the developer through prototype review. The reference implementation is the
throwaway prototype `prototype/v2/app.html` (double-click to open). Its `app.css` holds the
exact values. Copy the design, not the prototype's code.

## Direction

Professional, with a light game feel and a factory idea underneath. The user should recognise
what is happening from a repeatable pattern, without clutter. Use plain software engineering
words: Project, Pipeline, Node, Run, Task, Review, tokens.

Rejected along the way: heavy factory or game dressing (buildings, bosses), a trimmed-down plain
version, and a flat version that felt lifeless.

## Rules

- No cards or boxed containers. Lines divide regions.
- No helper text explaining the interface.
- Avoid the usual AI-product look: card grids, purple gradients, Inter, emoji, a sidebar dashboard.
- Nothing moves unless something is running. Respect reduced motion, and offer a motion setting.
- Colour marks state. Finished work is quiet.
- Keyboard access and visible focus everywhere, including flowchart nodes.

## Tokens

| Token | Value |
|---|---|
| ground / floor / side | `#2b3235` / `#1e2427` / `#252b2e` |
| line / ink / muted | `#414b4f` / `#e9ece7` / `#9eabaf` |
| waiting / running / done | `#6f7c81` / `#5aa9e6` / `#4fb3a9` |
| needs you / failed | `#f2b705` / `#e4572e` |

Fonts: Barlow Semi Condensed for the interface, Big Shoulders Stencil Display for the brand
name, a monospace for code. The prototype loads them from Google Fonts; the app must bundle them.

## Flowchart

- The canvas has a dot grid. Nodes are raised, with status lamps and typed ports.
- Rails run under connectors, and labelled work items travel on them. Active nodes glow.
- One shape per node kind: agent circle, command square, decision diamond, human hexagon,
  per-item stacked squares.
- Several runs on one pipeline show as a count on each node, with a picker for a single run.
- Details appear for the selected node only.

## Navigation

- Always shown: Shopfloor (home), Hub with its count of items needing the user, Learn, and a
  "More" menu holding Library, Add project and Settings. The developer confirmed this menu is fine.
- Inside a project: a project switcher followed by Board, Pipelines, Review and Code.
- Under Pipelines: Flow, Rules, Metrics.

## Screens

| Screen | Layout |
|---|---|
| Hub | "Needs you" list with inline actions, beside every project and pipeline with live runs; task box on top (Ctrl+K) |
| Board | Backlog, Running, Needs you, In review, Done |
| Pipelines | Toolbar, flowchart, node settings below |
| Review | Files, diff / guided tour / preview, checks and verdict |
| Code | File tree, editor and terminal, servers, preview and CI |
| Library | List, editor, writing assistant |
| Learn | Course list, drag-and-drop builder, course player |
| Add project | One step at a time, starting from the user's experience |
