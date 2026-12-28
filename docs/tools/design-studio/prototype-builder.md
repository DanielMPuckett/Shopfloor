# Prototype builder

Adds clicks, animation and logic so a design feels real.

- **Group:** Design studio, Design
- **Who uses it:** Designers, product owners
- **Existing products:** Figma, ProtoPie, Axure RP
- **Status:** Selected, not built

## What it must do

- Connect screens with clicks, drags, keys and delays.
- Animate between states.
- Add variables, conditions and typed input.
- Play on the desktop or a phone on the same network.
- Collect comments and where testers clicked.

**It is finished when** a sign-up flow with a wrong-password path can be tried on a phone and its results reviewed.

## How it interacts with the system

- **Receives:** `design`
- **Produces:** `design`, `dataset`, `video`
- **Saves:** Interactions are saved inside the design file. Test sessions are in the project database.
- **Limits and approvals:** Phone testing works on the local network and stops when the session ends.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [User research hub](../project-and-product-planning/user-research-hub.md), [Test recorder](../qa-workspace/test-recorder.md)

## How it is used in a pipeline

The prototype's main path becomes the acceptance test for the built app, step by step.

**The step passes when** every path ends on a screen and no condition is impossible to reach.

```yaml
- type: custom
  name: prototype-builder
  exec: shopfloor tool prototype-builder check-flows
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Figma: guide to prototyping](https://help.figma.com/hc/en-us/articles/360040314193-Guide-to-prototyping-in-Figma)
- [Figma: actions and conditions](https://help.figma.com/hc/en-us/articles/15253220891799-Multiple-actions-and-conditionals)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
