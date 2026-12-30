---
name: Shopfloor
description: A workbench for running agent pipelines, where colour only ever marks state.
colors:
  ground: "#2b3235"
  floor: "#1e2427"
  side: "#252b2e"
  raised: "#333b3f"
  node: "#3d474c"
  line: "#414b4f"
  ink: "#e9ece7"
  ink-hover: "#ffffff"
  muted: "#9eabaf"
  faint: "#9aa7ab"
  waiting: "#6f7c81"
  running: "#5aa9e6"
  done: "#4fb3a9"
  needs-you: "#f2b705"
  failed: "#e4572e"
  info-text: "#7bbbee"
  success-text: "#6cc4bb"
  error-text: "#f79a83"
typography:
  brand:
    fontFamily: "'Big Shoulders Stencil Display', 'Barlow Semi Condensed', sans-serif"
    fontWeight: 800
  title:
    fontFamily: "'Barlow Semi Condensed', ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.25
  heading:
    fontFamily: "'Barlow Semi Condensed', ui-sans-serif, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "'Barlow Semi Condensed', ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "'Barlow Semi Condensed', ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.4
  code:
    fontFamily: "'Geist Mono', ui-monospace, monospace"
    fontSize: "14px"
    lineHeight: 1.4
rounded:
  sm: "2px"
  md: "3px"
  xl: "4px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.floor}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
  button-secondary:
    backgroundColor: "{colors.node}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "8px 16px"
  button-destructive:
    backgroundColor: "{colors.error-text}"
    textColor: "{colors.floor}"
    rounded: "{rounded.md}"
  input:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "8px 12px"
  list-row:
    textColor: "{colors.ink}"
    padding: "12px 20px"
---

# Interface design

Agreed with the developer through prototype review. The reference implementation is the
throwaway prototype `prototype/v2/app.html` (double-click to open). Its `app.css` holds the
exact values. Copy the design, not the prototype's code.

## Overview

**Creative North Star: "The Workbench"**

Plain tools laid out the same way every time, so that knowing one means knowing the next. The bench is quiet. Lines separate its parts, the main action is plain ink, and a colour appears only when a piece of work has a state to report.

**Key Characteristics:**
- Flat and ruled: no cards, and shadows only under things that float.
- Dark only, on cool slate surfaces.
- Five states, each shown as a lamp with its name.
- One narrow interface face, set a little larger to suit it.

## Direction

Professional, with a light game feel and a factory idea underneath. The user should recognise
what is happening from a repeatable pattern, without clutter. Use plain software engineering
words: Project, Pipeline, Node, Run, Task, Review, tokens.

Rejected along the way: heavy factory or game dressing (buildings, bosses), a trimmed-down plain
version, and a flat version that felt lifeless.

## Rules

- No cards or boxed containers. Lines divide regions.
- No helper text explaining the interface. Where a term needs explaining, put it behind a question
  mark that shows it on hover and focus (`ui/Hint`).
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
2. Add a light version of the code editor theme in `src/renderer/src/components/code/monacoOptions.ts`.
3. Add `'light'` to `AVAILABLE_THEMES` in `src/renderer/src/stores/appStore.ts`. The switch returns to the More menu.

Fonts: Barlow Semi Condensed for the interface, Big Shoulders Stencil Display for the brand
name, a monospace for code. The app bundles them.

## Colors

Cool slate surfaces and off-white ink, with five state colours that are the only hues on the bench. Values and their CSS names are under Tokens.

### Primary
- **Ink:** text and main actions. It turns white on hover.

### Neutral
- **Ground, side, floor:** the page; bars and side panels; canvases and code.
- **Raised, node:** fields, menus and hover; flowchart nodes and secondary buttons.
- **Line:** every divider and field border.
- **Muted, faint:** secondary text; waiting state.

### State
- **Waiting, running, done, needs you, failed:** lamps, node outlines and shapes. Small text uses the lighter `info`, `success`, `warning`, `error` and `text-faint`.

### Named Rules
**The Lamp Rule.** A hue means a state. Never use one to decorate, to brand or to tell item types apart.

**The Name Beside It Rule.** State never depends on colour alone: show it with `ui/StateLabel`.

## App icon

`build/icon.svg` is the source: a stencil S in three parts, one after the other like the steps of a
pipeline, in `floor` on `needs-you`, the colours of the name in the top bar. It has its own
background, so it reads the same on light and dark. Its edges sit on a grid of 64, which keeps it
sharp at 16 pixels. After a change, run `node scripts/make-icons.mjs` and commit the files it writes.

## Typography

**Interface:** Barlow Semi Condensed. **Code and paths:** Geist Mono. **Brand name only:** Big Shoulders Stencil Display.

### Hierarchy
- **Title** (600, 22px): the page heading. `text-xl`.
- **Heading** (700, 19px): a region's heading, such as the Hub task box. `text-lg`.
- **Body** (400, 16px): the default, including buttons and fields. `text-sm`.
- **Label** (600, 14px): small buttons and secondary detail. `text-xs`.
- **Code** (400, 14px, mono): file names, paths and keys.

The smallest size is 13px (`text-2xs`). Long prose stays within 68 to 72 characters a line.

## Layout

Full-height regions divided by 1px lines, under a top bar. Each region scrolls on its own, so a scrolling region is also `position: relative`, or hidden positioned elements stretch the whole window. Rows are padded 12px by 20px. Related controls sit 8px apart. Columns stack and toolbars wrap in narrow windows; the window is checked down to 800 by 600.

## Elevation & Depth

Flat. Depth comes from the surface steps: floor, side, ground, raised, node. Only dialogs and menus, which float above the page, cast a shadow, over a 65% scrim for dialogs.

### Shadow Vocabulary
- **Menu** (`0 6px 16px rgb(0 0 0 / 0.35)`): dropdowns and select lists.
- **Dialog** (`0 12px 32px rgb(0 0 0 / 0.45)`): dialogs.

## Shapes

Nearly square: 2px to 4px corners. State lamps are circles. On the flowchart, a node's shape says its kind (see Flowchart).

## Components

### Buttons
Compact and solid, 36px high (32px small), 600 weight, pressing in slightly when clicked.
- **Primary:** ink with floor-coloured text. One per region.
- **Secondary:** node fill. **Outline:** line border. **Ghost:** muted text that lights on hover.
- **Destructive:** error fill, only for confirming something that cannot be undone.
- **Disabled:** half opacity.

### Fields
`ui/Input`, `ui/Textarea`, `ui/Select` and `ui/NativeSelect`: raised fill, line border, 3px corners. Focus adds a 2px running-blue ring. A placeholder is not a label.

### Lists and tables
Ruled rows with no boxes around them. A selected row takes a tinted fill. Arrow keys move through lists, trees and tabs.

### Navigation
Top bar links in muted text. The current one is ink with a 3px ink underline; a count beside Hub is warning yellow.

### Dialogs
`ui/Dialog`: title, body and right-aligned actions, closed by Escape, returning focus to what opened it.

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
  Review, Code, Tools, Metrics, Evaluate and Tech debt. Metrics leads to Grade history.

## Screens

| Screen | Layout |
|---|---|
| Hub | Task box with a project picker on top; below it every project, with its live runs or when it was last active, beside the "Needs you" list with one action per item |
| Board | Backlog, Running, Needs you, In review, Done |
| Pipelines | Toolbar, flowchart, node settings below |
| Review | Files, diff with its comments / guided tour / preview, checks and verdict |
| Code | File tree, editor and terminal, servers, preview and CI |
| Tools | Every built tool by field; each opens its own screen (see Tools below) |
| Tech debt | The last check, with why a tool failed; the trend; then the problems, errors first |
| Library | List, editor, writing assistant; under "For tools", the library of each tool |
| Learn | Course list, drag-and-drop builder, course player |
| Add project | One step at a time, starting from the user's experience |

## Tools

Every tool uses the same parts, so that a user who knows one tool can find their way in the next.

| Part | What it does |
|---|---|
| `src/renderer/src/components/tools/ToolFrame.tsx` | Header, result, left list, main area, right details |
| `src/renderer/src/components/tools/ResultBar.tsx` | What the last check found and the measured reason, directly under the header |
| `src/renderer/src/components/tools/SendToMenu.tsx` | The one way to pass an item on. The tools that open the item come first; every other tool gets a task with the item attached |
| `src/renderer/src/components/tools/SendItem.tsx` | Send to for a real item. It opens the receiving tool's screen (`screens.ts`) with the item in it |
| `src/renderer/src/components/tools/lessons/LessonPanel.tsx` | The Learn button and the lesson beside the tool. `ToolFrame` shows both when it gets `lesson` |
| `src/renderer/src/components/library/ToolLibrary.tsx` | What users add to a tool, such as parts: search, preview, copy, import, export, change, delete, and which designs use an entry. A tool gives its preview and its fields in `entryViews.ts` |
| `src/renderer/src/components/circuit/Marks.tsx` | Draws parts, wires and labels from `src/shared/circuit/draw.ts`, so that a part looks the same in the library, on a sheet and in a picture |
| `src/renderer/src/components/tools/ToolPicker.tsx` | Search over every tool, for Send to and for adding a step to a pipeline |
| `src/renderer/src/components/tools/toolInfo.ts` | What a tool accepts and makes, its pipeline step, and which ports join when two tools are connected |
| `src/renderer/src/components/pipeline/ToolOptionFields.tsx` | The settings of an action, from its list in `src/shared/tools.ts` |
| `src/renderer/src/components/items/ItemChip.tsx` | One item, the same in every tool: icon, name, state lamp |
| `ItemOriginLine`, in `src/renderer/src/components/items/ItemChip.tsx` | Which tool an item came from, who made it and when |
| `src/renderer/src/components/ui/StateLabel.tsx` | One of the five states, lamp and name together |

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

## Do's and Don'ts

The rules under Rules apply first.

### Do:
- **Do** reuse the components in `components/ui` before writing a control.
- **Do** show state with `ui/StateLabel`.
- **Do** confirm, or offer undo, before anything is lost.

### Don't:
- **Don't** write literal colours, font sizes or corner sizes.
- **Don't** use a state colour for anything but that state.
- **Don't** wrap a region in a card or add a shadow to make it stand out.

