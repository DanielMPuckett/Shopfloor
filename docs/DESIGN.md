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

The app's copy is `src/renderer/src/index.css`. Components use the tokens, never literal colours,
font sizes or corner sizes. Storybook shows them all under "Design System/Tokens".

| Token | Value | CSS name |
|---|---|---|
| ground / floor / side | `#2b3235` / `#1e2427` / `#252b2e` | `bg` / `floor` / `bg-subtle` |
| raised / node | `#333b3f` / `#3d474c` | `bg-raised` / `node` |
| line / ink / muted | `#414b4f` / `#e9ece7` / `#9eabaf` | `border` / `text` / `text-muted` |
| waiting / running / done | `#6f7c81` / `#5aa9e6` / `#4fb3a9` | `waiting` / `running` / `done` |
| needs you / failed | `#f2b705` / `#e4572e` | `needs-you` / `failed` |

The state colours fill lamps and shapes. Some are too dark for small text, so state text uses
lighter versions: `info` `#7bbbee`, `success` `#6cc4bb`, `warning` `#f2b705`, `error` `#f79a83`,
and `text-faint` `#9aa7ab` for waiting. `StateLabel` picks the right one.

Main actions are ink on ground, not a brand colour, because colour marks state. Item types are told
apart by icon and name for the same reason.

The app is dark only for now. To add a light theme:

1. Override the `--color-*` values and set `color-scheme: light` under `[data-theme='light']`.
2. Add a light version of the code editor theme in `components/code/monacoOptions.ts`.
3. Add `'light'` to `AVAILABLE_THEMES` in `stores/appStore.ts`. The switch returns to the More menu.

Fonts: Barlow Semi Condensed for the interface, Big Shoulders Stencil Display for the brand
name, a monospace for code. The app bundles them.

## Flowchart

- The canvas has a dot grid. Nodes are raised, with status lamps and typed ports.
- Rails run under connectors, and labelled work items travel on them. Active nodes glow.
- One shape per node kind: agent circle, command square, decision diamond, human hexagon,
  per-item stacked squares.
- Several runs on one pipeline show as a count on each node, with a picker for a single run.
- Details appear for the selected node only.

## Navigation

- Always shown: Shopfloor (home), Hub with its count of items needing the user, All boards, Learn, and a
  "More" menu holding Library, Add project and Settings. The developer confirmed this menu is fine.
- Inside a project: a project switcher, which also holds Project settings, followed by Board, Pipelines,
  Review, Code, Metrics, Evaluate and Tech debt. Metrics leads to Grade history.

## Screens

| Screen | Layout |
|---|---|
| Hub | Task box with a project picker on top; below it every project, with its live runs or when it was last active, beside the "Needs you" list with one action per item |
| Board | Backlog, Running, Needs you, In review, Done |
| Pipelines | Toolbar, flowchart, node settings below |
| Review | Files, diff with its comments / guided tour / preview, checks and verdict |
| Code | File tree, editor and terminal, servers, preview and CI |
| Tech debt | The last check, with why a tool failed; the trend; then the problems, errors first |
| Library | List, editor, writing assistant |
| Learn | Course list, drag-and-drop builder, course player |
| Add project | One step at a time, starting from the user's experience |

## Tools

Every tool uses the same parts, so that a user who knows one tool can find their way in the next.

| Part | What it does |
|---|---|
| `tools/ToolFrame` | Header, result, left list, main area, right details |
| `tools/ResultBar` | What the last check found and the measured reason, directly under the header |
| `tools/SendToMenu` | The one way to pass an item on. The tools that open the item come first; every other tool gets a task with the item attached |
| `tools/ToolPicker` | Search over every tool, for Send to and for adding a step to a pipeline |
| `tools/toolInfo` | What a tool accepts and makes, its pipeline step, and which ports join when two tools are connected |
| `items/ItemChip` | One item, the same in every tool: icon, name, state lamp |
| `items/ItemOriginLine` | Which tool an item came from, who made it and when |
| `ui/StateLabel` | One of the five states, lamp and name together |

A tool's main area is one of eight layouts:

| Layout | For example |
|---|---|
| Canvas | Schematic editor, pipelines |
| Table with details | Packet analyzer |
| Board | Work board |
| Document | Report writer |
| Timeline | Logic analyzer, traces |
| Compare | Diff, visual testing |
| Dashboard | Metrics, alerts |
| Console | Terminal, serial monitor |

A tool with a library puts what the user made above what is built in, with one button at the top to make a
new one ("New part"). Making one replaces the whole tool until it is saved or cancelled, with a live view
in the main area and the fields on the right. Built-in entries are copied, never changed.

"Prototypes/Three tools" in Storybook shows three of them passing one piece of work: the Packet
analyzer finds a problem, the Work board tracks it, and the Schematic editor fixes it.
